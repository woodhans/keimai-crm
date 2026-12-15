package com.keimai.crm.feature.customers

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** 公共池分页：总页数计算的边界用例。 */
class PaginationTest {

    @Test
    fun `空列表按1页算`() {
        assertEquals(1, totalPages(0, 50))
    }

    @Test
    fun `不足一页向上取整到1页`() {
        assertEquals(1, totalPages(1, 50))
        assertEquals(1, totalPages(50, 50))
    }

    @Test
    fun `整页与零头向上取整`() {
        assertEquals(2, totalPages(51, 50))
        assertEquals(2, totalPages(100, 50))
        assertEquals(3, totalPages(101, 50))
    }
}
