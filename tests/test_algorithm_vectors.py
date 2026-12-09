#!/usr/bin/env python3
"""Independent fixed-answer vector check for KeiMai CRM (QA C10.7).

Standard library only: hashlib, hmac, re, pathlib, sys.

The expected values are NOT hardcoded here. This script parses the exported
constants from the two TypeScript util files and recomputes every digest from
scratch, so a TS-side regression or a hand-edited hex value is detected.

  dedup_key = SHA256(UTF8("salesId|phoneHash|callDateMs|durationSec")).hexdigest()

  canonical = "|".join("field=value" for field in ASCII-ascending fixed order)
  prk       = HMAC-SHA256(key=salt, msg=nonce)
  key       = HMAC-SHA256(key=prk, msg=info || 0x01)[:32]   # HKDF-SHA256, L=32
  checksum  = HMAC-SHA256(key=key, msg=UTF8(canonical)).hexdigest()

Run: python tests/test_algorithm_vectors.py
"""

from __future__ import annotations

import hashlib
import hmac
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEDUP_TS = ROOT / "packages" / "shared" / "src" / "utils" / "dedup.util.ts"
CANON_TS = ROOT / "packages" / "shared" / "src" / "utils" / "canonical.util.ts"

# The fixed ASCII-ascending field order, declared independently of the TS file.
FIXED_FIELD_ORDER = (
    "callDateMs",
    "callToken",
    "customerId",
    "dataSource",
    "deviceId",
    "direction",
    "durationSec",
    "offline",
    "phoneHash",
    "salesId",
)

DEDUP_VECTOR_RE = re.compile(
    r"salesId:\s*(\d+),\s*"
    r"phoneHash:\s*'([0-9a-f]{64})',\s*"
    r"callDateMs:\s*(\d+),\s*"
    r"durationSec:\s*(\d+),\s*"
    r"expectedDedupKey:\s*'([0-9a-f]{64})'",
    re.S,
)

CANON_VECTOR_RE = re.compile(
    r"input:\s*\{(.*?)\},\s*"
    r"expectedCanonical:\s*'([^']*)',\s*"
    r"expectedChecksum:\s*'([0-9a-f]{64})'",
    re.S,
)


def read_ts(path: Path) -> str:
    """Read a TS source file as UTF-8."""
    return path.read_text(encoding="utf-8")


def scalar(text: str, name: str) -> str:
    """Extract `export const NAME = 'value'` from TS source."""
    match = re.search(r"export\s+const\s+" + re.escape(name) + r"\s*=\s*'([^']*)'", text)
    assert match is not None, "missing TS constant: " + name
    return match.group(1)


def block(text: str, name: str) -> str:
    """Extract the body of an exported constant array up to `] as const;`."""
    assert ("export const " + name) in text, "missing TS vector array: " + name
    return text.split("export const " + name, 1)[1].split("] as const;", 1)[0]


def grab(pattern: str, body: str) -> str:
    """Extract one capture group from an input object literal."""
    match = re.search(pattern, body)
    assert match is not None, "cannot parse field: " + pattern
    return match.group(1)


def parse_input(body: str) -> dict:
    """Parse a CanonicalReport object literal into a Python dict."""
    customer_raw = grab(r"customerId:\s*(null|\d+)", body)
    return {
        "callDateMs": int(grab(r"callDateMs:\s*(\d+)", body)),
        "callToken": grab(r"callToken:\s*'([^']*)'", body),
        "customerId": None if customer_raw == "null" else int(customer_raw),
        "dataSource": grab(r"dataSource:\s*'([^']*)'", body),
        "deviceId": grab(r"deviceId:\s*'([^']*)'", body),
        "direction": grab(r"direction:\s*'([^']*)'", body),
        "durationSec": int(grab(r"durationSec:\s*(\d+)", body)),
        "offline": grab(r"offline:\s*(true|false)", body) == "true",
        "phoneHash": grab(r"phoneHash:\s*'([0-9a-f]{64})'", body),
        "salesId": int(grab(r"salesId:\s*(\d+)", body)),
    }


def norm(value) -> str:
    """Mirror normalizeFieldValue() in canonical.util.ts."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def build_canonical(fields: dict) -> str:
    """Recompute the canonical string using the independent fixed field order."""
    return "|".join("%s=%s" % (f, norm(fields[f])) for f in FIXED_FIELD_ORDER)


def derive_key(nonce: str, salt: str, info: str) -> bytes:
    """HKDF-SHA256 Extract+Expand; L=32 needs exactly one T(1) block."""
    prk = hmac.new(salt.encode("utf-8"), nonce.encode("utf-8"), hashlib.sha256).digest()
    okm = hmac.new(prk, info.encode("utf-8") + b"\x01", hashlib.sha256).digest()
    return okm[:32]


def recompute_dedup(sales_id: int, phone_hash: str, call_date_ms: int, duration_sec: int):
    """Return (material, sha256_hex)."""
    material = "|".join(
        [str(sales_id), phone_hash, str(call_date_ms), str(duration_sec)]
    )
    return material, hashlib.sha256(material.encode("utf-8")).hexdigest()


def main() -> int:
    dedup_text = read_ts(DEDUP_TS)
    canon_text = read_ts(CANON_TS)

    separator = scalar(dedup_text, "DEDUP_SEPARATOR")
    assert separator == "|", "DEDUP_SEPARATOR changed: " + repr(separator)

    nonce = scalar(canon_text, "CHECKSUM_TEST_NONCE")
    salt = scalar(canon_text, "CHECKSUM_TEST_SALT")
    info = scalar(canon_text, "SIGNING_KEY_INFO")
    assert nonce and salt and info, "empty test nonce / salt / info"

    # Cross-check the TS field order against the independently declared order.
    fields_block = block(canon_text, "CANONICAL_FIELDS")
    ts_fields = tuple(re.findall(r"'([A-Za-z]+)'", fields_block))
    assert ts_fields == FIXED_FIELD_ORDER, (
        "TS CANONICAL_FIELDS drift: %r != %r" % (ts_fields, FIXED_FIELD_ORDER)
    )
    assert list(ts_fields) == sorted(ts_fields), "TS field order is not ASCII ascending"

    key = derive_key(nonce, salt, info)

    print("KeiMai CRM | fixed-answer vectors | Python stdlib vs TS constants")
    print("TS sources: " + str(DEDUP_TS.relative_to(ROOT)))
    print("            " + str(CANON_TS.relative_to(ROOT)))
    print("HKDF: nonce=%s salt=%s info=%s" % (nonce, salt, info))
    print("derived_key(hex) = " + key.hex())
    print()

    dedup_matches = DEDUP_VECTOR_RE.findall(block(dedup_text, "DEDUP_TEST_VECTORS"))
    assert len(dedup_matches) >= 2, "need at least 2 DEDUP_TEST_VECTORS, got %d" % len(
        dedup_matches
    )

    print("[dedup] %d vectors" % len(dedup_matches))
    ok = 0
    for idx, (sid, phash, cdate, dur, expected) in enumerate(dedup_matches, 1):
        material, actual = recompute_dedup(int(sid), phash, int(cdate), int(dur))
        print("  D%d | material = %s" % (idx, material))
        print("     | expected = %s" % expected)
        print("     | actual   = %s" % actual)
        assert actual == expected, "D%d dedup mismatch: %s != %s" % (idx, actual, expected)
        ok += 1
        print("     | MATCH")
    print()

    canon_matches = CANON_VECTOR_RE.findall(block(canon_text, "CANONICAL_TEST_VECTORS"))
    assert len(canon_matches) >= 2, "need at least 2 CANONICAL_TEST_VECTORS, got %d" % len(
        canon_matches
    )

    print("[canonical] %d vectors" % len(canon_matches))
    for idx, (body, expected_canon, expected_sum) in enumerate(canon_matches, 1):
        fields = parse_input(body)
        canonical = build_canonical(fields)
        actual_sum = hmac.new(
            key, canonical.encode("utf-8"), hashlib.sha256
        ).hexdigest()
        print("  C%d | canonical = %s" % (idx, canonical))
        print("     | expected_checksum = %s" % expected_sum)
        print("     | actual_checksum   = %s" % actual_sum)
        assert canonical == expected_canon, (
            "C%d canonical mismatch:\n  TS  : %s\n  calc: %s"
            % (idx, expected_canon, canonical)
        )
        assert actual_sum == expected_sum, (
            "C%d checksum mismatch: %s != %s" % (idx, actual_sum, expected_sum)
        )
        ok += 1
        print("     | MATCH")

    total = len(dedup_matches) + len(canon_matches)
    print()
    print(
        "RESULT: %d/%d vectors matched (%d dedup + %d canonical); 0 mismatches; "
        "field order ASCII-ascending OK"
        % (ok, total, len(dedup_matches), len(canon_matches))
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
