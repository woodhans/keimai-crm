package com.keimai.crm.feature.customers

import com.keimai.crm.core.net.TrajectoryDto
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * 回归：详情页轨迹列表崩溃（Key "CUSTOMER_READ_PLAIN_PHONE" was already used）。
 *
 * 每次打开客户详情都会写一条 CUSTOMER_READ_PLAIN_PHONE 审计；多条记录
 * at/action/actorId 完全相同时，仅用业务字段拼 key 会重复，Compose 直接抛异常。
 */
class TrajectoryKeyTest {

    private fun row(action: String = "CUSTOMER_READ_PLAIN_PHONE") = TrajectoryDto(
        at = "",
        action = action,
        actorId = 3L,
        detail = null,
    )

    @Test
    fun `完全相同业务字段的多条轨迹也必须生成不同key`() {
        val duplicated = listOf(row(), row(), row())
        val keys = duplicated.mapIndexed { index, item -> trajectoryKey(index, item) }
        assertEquals(3, keys.toSet().size)
    }

    @Test
    fun `业务字段不同时key自然不同`() {
        val keyA = trajectoryKey(0, row("CUSTOMER_IMPORT"))
        val keyB = trajectoryKey(0, row("CUSTOMER_READ_PLAIN_PHONE"))
        assertTrue(keyA != keyB)
    }
}
