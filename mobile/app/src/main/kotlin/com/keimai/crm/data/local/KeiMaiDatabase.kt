package com.keimai.crm.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Database(
    entities = [PendingReportEntity::class, OpenCallSessionEntity::class],
    // v2：CH-49 open_call_session.customer_id 可为 NULL（手动拨号）；表为短期可重建数据。
    version = 2,
    // 队列与在途会话都是可重建的短期数据，不导出 schema。
    exportSchema = false,
)
abstract class KeiMaiDatabase : RoomDatabase() {
    abstract fun pendingReports(): PendingReportDao
    abstract fun openCallSessions(): OpenCallSessionDao
}

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {

    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): KeiMaiDatabase =
        Room.databaseBuilder(context, KeiMaiDatabase::class.java, "keimai.db")
            .fallbackToDestructiveMigration()
            .build()

    @Provides
    fun providePendingReportDao(database: KeiMaiDatabase): PendingReportDao = database.pendingReports()

    @Provides
    fun provideOpenCallSessionDao(database: KeiMaiDatabase): OpenCallSessionDao =
        database.openCallSessions()
}
