# =============================================================================
# 本地容器冒烟脚本（第一期单机拓扑）
#   前置：docker compose up -d（mysql/redis/api/ws/scheduler/nginx），
#        且已写入本地测试账号（见 tests/local_seed_users.sql：
#        admin_test / sup_test / sales1 / sales2，密码均为 Test@12345）。
#   运行：pwsh -File tests/local_smoke.ps1
#   说明：所有业务错误按契约返回 HTTP 200 + body.code，脚本按 code 断言。
# =============================================================================

$ErrorActionPreference = 'Stop'
$Base = 'http://127.0.0.1:8443/api/v1'
$script:Pass = 0
$script:Fail = 0
$script:Results = @()

function Call-Api {
  param(
    [string]$Method,
    [string]$Path,
    [string]$Token,
    $Body,
    [switch]$RawResponse
  )
  $headers = @{}
  if ($Token) { $headers['Authorization'] = "Bearer $Token" }
  $params = @{
    Uri         = "$Base$Path"
    Method      = $Method
    Headers     = $headers
    ContentType = 'application/json; charset=utf-8'
    TimeoutSec  = 30
  }
  if ($null -ne $Body) {
    $params['Body'] = [System.Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 10 -Compress))
  }
  # 注意：局部变量名不能与参数同名（PowerShell 变量大小写不敏感），故用 $jsonText 而非 $raw。
  $jsonText = $null
  for ($attempt = 1; $attempt -le 5; $attempt++) {
    # nginx 对 /api 限流 60r/m（burst=20），冒烟按 1.2s 间隔发请求，避免自触发 429。
    Start-Sleep -Milliseconds 1200
    try {
      $jsonText = (Invoke-WebRequest @params -UseBasicParsing).Content
      break
    } catch {
      $status = $_.Exception.Response.StatusCode.value__
      if ($status -eq 429 -and $attempt -lt 5) {
        Write-Host "  (429 限流，等待后重试 $attempt/5)" -ForegroundColor DarkYellow
        Start-Sleep -Seconds 5
        continue
      }
      throw
    }
  }
  # -RawResponse 返回原始文本：需要逐字回传服务端字符串时用它，避免 DateTime 往返改写。
  if ($RawResponse) { return $jsonText }
  return $jsonText | ConvertFrom-Json
}

# 从原始 JSON 文本里取字符串字段。
# ConvertFrom-Json 会把 ISO 时间串转成 DateTime，再 ConvertTo-Json 时毫秒尾随零会被裁掉
# （.800 → .8、.000 → 无小数），服务端 issuedAt 逐字比对就会误判 40914。
function Raw-Field([string]$Json, [string]$Name) {
  $pattern = '"' + [regex]::Escape($Name) + '"\s*:\s*"([^"]*)"'
  $match = [regex]::Match($Json, $pattern)
  if ($match.Success) { return $match.Groups[1].Value }
  return $null
}

function Check {
  param([string]$Name, [bool]$Ok, [string]$Detail = '')
  if ($Ok) {
    $script:Pass++
    $script:Results += "PASS  $Name"
  } else {
    $script:Fail++
    $script:Results += "FAIL  $Name  => $Detail"
  }
}

function Hex-Random([int]$Len = 64) {
  $bytes = New-Object byte[] ($Len / 2)
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''
}

function Sha256-Hex([string]$Text) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $bytes = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($Text))
  return ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''
}

Write-Host "=== 1. 健康检查 ===" -ForegroundColor Cyan
$health = Call-Api GET '/health' $null $null
Check 'health.code=0' ($health.code -eq 0) ($health | ConvertTo-Json -Compress)
Check 'health 单层信封(data.status=ok)' ($health.data.status -eq 'ok' -and $null -eq $health.data.code) ($health | ConvertTo-Json -Compress -Depth 4)
Write-Host "health.wallClock = $($health.data.wallClock)"

Write-Host "=== 2. 三角色登录 ===" -ForegroundColor Cyan
$accounts = @{ admin = 'admin_test'; sup = 'sup_test'; sales1 = 'sales1'; sales2 = 'sales2' }
$tokens = @{}
$ids = @{}
foreach ($k in $accounts.Keys) {
  $r = Call-Api POST '/auth/login' $null @{ account = $accounts[$k]; password = 'Test@12345' }
  Check "login.$k code=0" ($r.code -eq 0) ($r.message)
  if ($r.code -eq 0) {
    $tokens[$k] = $r.data.accessToken
    $ids[$k] = $r.data.user.id
  }
}
foreach ($k in $tokens.Keys) { Write-Host ("  {0}: id={1} account={2}" -f $k, $ids[$k], $accounts[$k]) }

Write-Host "=== 3. RBAC：SALES 不得导入客户 ===" -ForegroundColor Cyan
$bad = Call-Api POST '/customers/import' $tokens['sales1'] @{ importJobId = "smoke-bad-$([guid]::NewGuid())"; rows = @(@{ name = 'x'; phone = '13900000009' }) }
Check 'sales1.import rejected' ($bad.code -ne 0) "code=$($bad.code)"

Write-Host "=== 4. ADMIN 导入客户 + 手机号查重 ===" -ForegroundColor Cyan
$randSuffix = (Get-Random -Minimum 10000000 -Maximum 99999999)
$phoneA = "138$randSuffix"
$phoneB = "139$randSuffix"
$jobId = "smoke-$([guid]::NewGuid())"
$imp = Call-Api POST '/customers/import' $tokens['admin'] @{
  importJobId = $jobId
  rows        = @(
    @{ name = '冒烟客户A'; phone = $phoneA; company = '测试公司'; remark = '' },
    @{ name = '冒烟客户B'; phone = $phoneB; company = '测试公司'; remark = '' }
  )
}
Check 'admin.import created=2' ($imp.code -eq 0 -and $imp.data.created -eq 2) ($imp | ConvertTo-Json -Compress -Depth 6)
$custA = $imp.data.customerIds[0]
$custB = $imp.data.customerIds[1]

$dup = Call-Api POST '/customers/import' $tokens['admin'] @{
  importJobId = "smoke-dup-$([guid]::NewGuid())"
  rows        = @(@{ name = '冒烟客户A'; phone = $phoneA; remark = '' })
}
Check 'duplicate skipped=1' ($dup.code -eq 0 -and $dup.data.duplicated -eq 1) ($dup | ConvertTo-Json -Compress -Depth 6)

Write-Host "=== 5. 数据范围：SALES 初始看不到未分配客户 ===" -ForegroundColor Cyan
$list0 = Call-Api GET '/customers' $tokens['sales1'] $null
$beforeIds = @($list0.data | ForEach-Object { $_.id })
Check 'sales1 cannot see unassigned A' ($list0.code -eq 0 -and -not ($beforeIds -contains $custA)) "ids=$($beforeIds -join ',')"

Write-Host "=== 6. 抢领并发互斥 ===" -ForegroundColor Cyan
$c1 = Call-Api POST "/customers/$custA/claim" $tokens['sales1'] @{ version = 0 }
Check 'sales1 claim A' ($c1.code -eq 0 -and $c1.data.version -eq 1) ($c1 | ConvertTo-Json -Compress -Depth 4)
$c2 = Call-Api POST "/customers/$custA/claim" $tokens['sales2'] @{ version = 0 }
Check 'sales2 claim A rejected(40910)' ($c2.code -eq 40910) "code=$($c2.code)"
$c3 = Call-Api POST "/customers/$custB/claim" $tokens['sales2'] @{ version = 0 }
Check 'sales2 claim B' ($c3.code -eq 0) ($c3 | ConvertTo-Json -Compress -Depth 4)

Write-Host "=== 7. 手机号脱敏与明文审计 ===" -ForegroundColor Cyan
$d1 = Call-Api GET "/customers/$custA" $tokens['sales1'] $null
Check 'sales1 detail phonePlain=null' ($d1.code -eq 0 -and $null -eq $d1.data.phonePlain) ($d1 | ConvertTo-Json -Compress -Depth 4)
$d2 = Call-Api GET "/customers/$custA" $tokens['admin'] $null
Check 'admin detail phonePlain' ($d2.code -eq 0 -and $d2.data.phonePlain -eq $phoneA) "phonePlain=$($d2.data.phonePlain)"

Write-Host "=== 8. 通话令牌 + 首次入账判定 ===" -ForegroundColor Cyan
# 旧端兼容字段：服务端签发时一律忽略，改为下发 customer.phone_hash 作为权威盲索引。
$clientPhoneHash = Sha256-Hex $phoneA
$tkRaw = Call-Api -RawResponse POST '/calls/token' $tokens['sales1'] @{
  customerId      = $custA
  phoneHash       = $clientPhoneHash
  appVersion      = '2.1.0'
  deviceId        = 'dev-smoke-1'
  clientRequestId = [guid]::NewGuid().ToString()
}
$tk = $tkRaw | ConvertFrom-Json
# issuedAt 必须取原始串回传：DateTime 往返会裁掉毫秒尾随零，服务端逐字比对会误判 40914。
$tkIssuedAt = Raw-Field $tkRaw 'issuedAt'
Check 'issue call token (phone + authoritative phoneHash)' ($tk.code -eq 0 -and $tk.data.phone -eq $phoneA -and $tk.data.phoneHash -match '^[0-9a-f]{64}$' -and $tk.data.phoneHash -ne $clientPhoneHash) ($tk | ConvertTo-Json -Compress -Depth 4)
# ★ 后续上报与 dedup 必须使用服务端下发的权威盲索引（端侧自算值会被 40913 拒绝）。
$phoneHash = $tk.data.phoneHash
$callDateMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$belongMonth = (Get-Date).ToString('yyyy-MM')
$salesId = $ids['sales1']

function Build-Report {
  param(
    [int]$Duration,
    [string]$Token,
    [string]$Dedup,
    [string]$IssuedAt,
    [int]$SnapshotSec,
    [string]$Level
  )
  @{
    callToken             = $Token
    salesId               = $salesId
    customerId            = $custA
    phoneHash             = $phoneHash
    callDateMs            = $callDateMs
    durationSec           = $Duration
    direction             = 'OUTGOING'
    dataSource            = 'CALLLOG_ANDROID'
    deviceId              = 'dev-smoke-1'
    offline               = $false
    dialAt                = [DateTimeOffset]::FromUnixTimeMilliseconds($callDateMs).ToString('o')
    belongMonth           = $belongMonth
    thresholdSnapshotSec  = $SnapshotSec
    thresholdLevel        = $Level
    thresholdIssuedAt     = $IssuedAt
    confidence            = 'HIGH'
    reviewStatus          = 'NONE'
    queueType             = 'NORMAL'
    reasonCode            = $null
    isCountedPerformance  = $false
    dedupKey              = $Dedup
    checksum              = (Hex-Random 64)
    reportedAt            = [DateTimeOffset]::UtcNow.ToString('o')
    appVersion            = '2.1.0'
    clientRequestId       = [guid]::NewGuid().ToString()
  }
}

$dedup1 = Sha256-Hex "$salesId|$phoneHash|$callDateMs|45"
$rep1 = Call-Api POST '/calls/report' $tokens['sales1'] (Build-Report -Duration 45 -Token $tk.data.callToken -Dedup $dedup1 -IssuedAt $tkIssuedAt -SnapshotSec $tk.data.thresholdSnapshotSec -Level $tk.data.thresholdLevel)
Check 'report 45s isValid=true' ($rep1.code -eq 0 -and $rep1.data.isValid -eq $true -and $rep1.data.isDuplicate -eq $false) ($rep1 | ConvertTo-Json -Compress -Depth 6)

$rep1b = Call-Api POST '/calls/report' $tokens['sales1'] (Build-Report -Duration 45 -Token $tk.data.callToken -Dedup $dedup1 -IssuedAt $tkIssuedAt -SnapshotSec $tk.data.thresholdSnapshotSec -Level $tk.data.thresholdLevel)
Check 'duplicate report idempotent' ($rep1b.code -eq 0 -and $rep1b.data.isDuplicate -eq $true) ($rep1b | ConvertTo-Json -Compress -Depth 6)

$tk2Raw = Call-Api -RawResponse POST '/calls/token' $tokens['sales1'] @{
  customerId      = $custA
  phoneHash       = $clientPhoneHash
  appVersion      = '2.1.0'
  deviceId        = 'dev-smoke-1'
  clientRequestId = [guid]::NewGuid().ToString()
}
$tk2 = $tk2Raw | ConvertFrom-Json
$tk2IssuedAt = Raw-Field $tk2Raw 'issuedAt'
$dedup2 = Sha256-Hex "$salesId|$phoneHash|$($callDateMs + 1000)|10"
$rep2 = Call-Api POST '/calls/report' $tokens['sales1'] (@{
  callToken            = $tk2.data.callToken
  salesId              = $salesId
  customerId           = $custA
  phoneHash            = $phoneHash
  callDateMs           = $callDateMs + 1000
  durationSec          = 10
  direction            = 'OUTGOING'
  dataSource           = 'CALLLOG_ANDROID'
  deviceId             = 'dev-smoke-1'
  offline              = $false
  dialAt               = [DateTimeOffset]::FromUnixTimeMilliseconds($callDateMs + 1000).ToString('o')
  belongMonth          = $belongMonth
  thresholdSnapshotSec = $tk2.data.thresholdSnapshotSec
  thresholdLevel       = $tk2.data.thresholdLevel
  thresholdIssuedAt    = $tk2IssuedAt
  confidence           = 'HIGH'
  reviewStatus         = 'NONE'
  queueType            = 'NORMAL'
  reasonCode           = $null
  isCountedPerformance = $false
  dedupKey             = $dedup2
  checksum             = (Hex-Random 64)
  reportedAt           = [DateTimeOffset]::UtcNow.ToString('o')
  appVersion           = '2.1.0'
  clientRequestId      = [guid]::NewGuid().ToString()
})
Check 'report 10s isValid=false' ($rep2.code -eq 0 -and $rep2.data.isValid -eq $false) ($rep2 | ConvertTo-Json -Compress -Depth 6)

Write-Host "=== 9. 快照篡改必须被拒 ===" -ForegroundColor Cyan
$tk3Raw = Call-Api -RawResponse POST '/calls/token' $tokens['sales1'] @{
  customerId = $custA; phoneHash = $clientPhoneHash; appVersion = '2.1.0'
  deviceId = 'dev-smoke-1'; clientRequestId = [guid]::NewGuid().ToString()
}
$tk3 = $tk3Raw | ConvertFrom-Json
$tk3IssuedAt = Raw-Field $tk3Raw 'issuedAt'
# 只篡改阈值秒数：令牌与 issuedAt 必须成对，否则测的就不是篡改而是错配。
$tampered = Build-Report -Duration 45 -Token $tk3.data.callToken -Dedup (Hex-Random 64) -IssuedAt $tk3IssuedAt -SnapshotSec 1 -Level $tk3.data.thresholdLevel
$rep3 = Call-Api POST '/calls/report' $tokens['sales1'] $tampered
Check 'tampered snapshot rejected(40914)' ($rep3.code -eq 40914) "code=$($rep3.code)"

Write-Host "=== 10. 通话列表数据范围 ===" -ForegroundColor Cyan
$calls1 = Call-Api GET '/calls' $tokens['sales1'] $null
$ownIds = @($calls1.data | ForEach-Object { $_.id })
Check 'sales1 sees own calls incl. new one' ($calls1.code -eq 0 -and ($ownIds -contains $rep1.data.callSessionId)) "count=$($ownIds.Count)"
$callsAdmin = Call-Api GET '/calls' $tokens['admin'] $null
Check 'admin sees all calls' ($callsAdmin.code -eq 0 -and @($callsAdmin.data).Count -ge 2) "count=$(@($callsAdmin.data).Count)"

Write-Host "=== 11. 结算：即时重算 → 确认 → 发放 ===" -ForegroundColor Cyan
$rules = Call-Api GET '/performance/rules' $tokens['admin'] $null
Check 'rules list' ($rules.code -eq 0) ($rules.message)
$recalc = Call-Api POST '/performance/rules/immediate-recalc' $tokens['admin'] @{
  month = $belongMonth; salesId = $salesId; reason = 'local smoke'
}
if ($recalc.code -eq 40915) {
  # 重跑场景：本月已有不可逆结算单，只校验存在性，不重复走状态机。
  $existing = Call-Api GET "/performance/results?month=$belongMonth&salesId=$salesId" $tokens['admin'] $null
  Check 'settlement already exists (rerun)' ($existing.code -eq 0 -and @($existing.data).Count -ge 1) "count=$(@($existing.data).Count)"
} else {
  Check "recalc DRAFT validCalls>=1" ($recalc.code -eq 0 -and $recalc.data.validCalls -ge 1 -and $recalc.data.status -eq 'DRAFT') ($recalc | ConvertTo-Json -Compress -Depth 6)
  $resultId = $recalc.data.id

  $conf = Call-Api POST "/performance/results/$resultId/confirm" $tokens['admin'] $null
  Check 'confirm -> CONFIRMED' ($conf.code -eq 0 -and $conf.data.status -eq 'CONFIRMED') ($conf | ConvertTo-Json -Compress -Depth 4)
  $pay = Call-Api POST "/performance/results/$resultId/pay" $tokens['admin'] @{ voucherNo = 'SMOKE-0001' }
  Check 'pay -> PAID' ($pay.code -eq 0 -and $pay.data.status -eq 'PAID') ($pay | ConvertTo-Json -Compress -Depth 4)
  $again = Call-Api POST "/performance/results/$resultId/confirm" $tokens['admin'] $null
  Check 'irreversible(40915)' ($again.code -eq 40915) "code=$($again.code)"
}

Write-Host "=== 12. 看板 / 模板 / 日志 ===" -ForegroundColor Cyan
$dash = Call-Api GET "/dashboard/daily?date=$((Get-Date).ToString('yyyy-MM-dd'))" $tokens['admin'] $null
Check 'dashboard daily' ($dash.code -eq 0) ($dash | ConvertTo-Json -Compress -Depth 4)
$tpl = Call-Api GET '/templates' $tokens['sales1'] $null
Check 'templates list >=3' ($tpl.code -eq 0 -and @($tpl.data).Count -ge 3) "count=$(@($tpl.data).Count)"
$logs = Call-Api GET '/logs' $tokens['admin'] $null
Check 'logs list non-empty' ($logs.code -eq 0 -and @($logs.data).Count -ge 1) "count=$(@($logs.data).Count)"
$logsSales = Call-Api GET '/logs' $tokens['sales1'] $null
Check 'sales1 logs forbidden' ($logsSales.code -ne 0) "code=$($logsSales.code)"

Write-Host "=== 13. 登出 / refresh 旋转的令牌吊销 ===" -ForegroundColor Cyan
$auth = Call-Api POST '/auth/login' $null @{ account = 'admin_test'; password = 'Test@12345' }
$t2 = $auth.data.accessToken
$r2 = $auth.data.refreshToken
$pre = Call-Api GET '/customers' $t2 $null
Check 'revoke: 登出前可访问' ($pre.code -eq 0) "code=$($pre.code)"
$lo = Call-Api POST '/auth/logout' $t2 @{}
Check 'revoke: logout code=0' ($lo.code -eq 0) "code=$($lo.code)"
$post = Call-Api GET '/customers' $t2 $null
Check 'revoke: 登出后访问被拒(40101)' ($post.code -eq 40101) "code=$($post.code)"
$rAfterLogout = Call-Api POST '/auth/refresh' $null @{ refreshToken = $r2 }
Check 'revoke: 登出后 refresh 被拒(40101)' ($rAfterLogout.code -eq 40101) "code=$($rAfterLogout.code)"

$auth3 = Call-Api POST '/auth/login' $null @{ account = 'admin_test'; password = 'Test@12345' }
$r3 = $auth3.data.refreshToken
$rot1 = Call-Api POST '/auth/refresh' $null @{ refreshToken = $r3 }
Check 'rotate: 首次 refresh 成功' ($rot1.code -eq 0) "code=$($rot1.code)"
$rot2 = Call-Api POST '/auth/refresh' $null @{ refreshToken = $r3 }
Check 'rotate: 旧 refreshToken 重放被拒(40101)' ($rot2.code -eq 40101) "code=$($rot2.code)"

Write-Host "`n=== 汇总 ===" -ForegroundColor Cyan
$script:Results | ForEach-Object { Write-Host $_ }
Write-Host ("PASS={0}  FAIL={1}" -f $script:Pass, $script:Fail)
if ($script:Fail -gt 0) { exit 1 } else { exit 0 }


