package com.keimai.crm.feature.customers

import com.keimai.crm.core.net.CustomerDetailDto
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

    @Test
    fun `多手机号按手机号1到3逐号展示`() {
        val rows = labeledPhoneValues("手机号", listOf("138****2337", "139****2338", "135****9955"))
        assertEquals(
            listOf(
                "手机号1" to "138****2337",
                "手机号2" to "139****2338",
                "手机号3" to "135****9955",
            ),
            rows,
        )
    }

    @Test
    fun `更多电话可含固话且空值显示占位`() {
        assertEquals(
            listOf("更多电话1" to "0734-8213379", "更多电话2" to "13501973755"),
            labeledPhoneValues("更多电话", splitPhoneValues("0734-8213379;13501973755")),
        )
        assertEquals(listOf("更多电话1" to "—"), labeledPhoneValues("更多电话", emptyList()))
    }

    @Test
    fun `呼叫按钮文案对手机号与固话都脱敏`() {
        assertEquals("138****1234", dialButtonLabel("13812341234"))
        assertEquals("010****8888", dialButtonLabel("010-88888888"))
    }

    @Test
    fun `多号码呼叫选项覆盖手机号与更多电话`() {
        val detail = CustomerDetailDto(
            id = 1L,
            name = "测试客户",
            phoneMask = "138****1234;139****5678",
            phones = listOf("138****1234", "139****5678"),
            morePhoneList = listOf("010-88888888"),
        )
        val options = dialOptions(detail)
        assertEquals(3, options.size)
        assertEquals(1, options[0].phoneIndex)
        assertEquals(null, options[0].phone)
        assertEquals("010-88888888", options[2].phone)
        assertEquals(null, options[2].phoneIndex)
        assertEquals("呼叫客户010****8888", "呼叫客户${options[2].display}")
    }
}
