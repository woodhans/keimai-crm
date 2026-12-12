package com.keimai.crm

import android.app.Activity
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * CH-32 诊断页：全局未捕获异常时显示堆栈，便于真机用户截图反馈。
 * 只在崩溃时出现，正常流程不可见；不采集、不外传任何用户数据。
 */
class CrashReportActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val stack = intent.getStringExtra(EXTRA_STACK) ?: "unknown error"

        val scroll = ScrollView(this)
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val title = TextView(this).apply {
            text = "应用遇到问题，请把下面内容截图发给管理员："
            textSize = 16f
            setPadding(24, 24, 24, 12)
        }
        val detail = TextView(this).apply {
            text = stack
            textSize = 11f
            setTextIsSelectable(true)
            setPadding(24, 0, 24, 24)
        }
        val close = Button(this).apply {
            text = "关闭"
            setOnClickListener { finish() }
        }
        box.addView(title)
        box.addView(detail)
        box.addView(close)
        scroll.addView(box)
        setContentView(scroll)
    }

    companion object {
        const val EXTRA_STACK = "stack"
    }
}
