package com.keimai.crm

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import com.keimai.crm.feature.call.CallCoordinator
import com.keimai.crm.ui.KeiMaiRoot
import com.keimai.crm.ui.theme.KeiMaiTheme
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    @Inject
    lateinit var coordinator: CallCoordinator

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            KeiMaiTheme {
                KeiMaiRoot()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // 回到前台兜底触发采集：系统落 CallLog 有延迟，省电策略也可能延后回调。
        coordinator.onAppResumed()
    }
}
