package com.keimai.crm.core.net

import com.keimai.crm.BuildConfig
import kotlinx.serialization.json.Json
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 把请求重写到用户配置的服务器地址。
 *
 * Retrofit 的 baseUrl 固定为占位地址，真正的主机由 [TokenStore.baseUrl] 决定，
 * 这样「服务器地址」可随时改而不必重建 Retrofit。
 */
class BaseUrlInterceptor @Inject constructor(
    private val store: TokenStore,
) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val origin = store.baseUrl.toHttpUrlOrNull()
            ?: throw IllegalStateException("服务器地址未配置或格式错误：${store.baseUrl}")
        val url = origin.newBuilder()
            .encodedPath(request.url.encodedPath)
            .encodedQuery(request.url.encodedQuery)
            .build()
        return chain.proceed(request.newBuilder().url(url).build())
    }
}

/** 注入 Bearer token；登录/刷新接口自身不带。 */
class AuthInterceptor @Inject constructor(
    private val store: TokenStore,
) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        if (isAuthRoute(request.url.encodedPath)) return chain.proceed(request)
        val token = store.accessToken
        if (token.isNullOrBlank()) return chain.proceed(request)
        return chain.proceed(
            request.newBuilder().header("Authorization", "Bearer $token").build(),
        )
    }
}

/** 401 时刷新一次 access token 并重放请求；刷新失败即放弃，由 UI 退回登录。 */
class TokenAuthenticator @Inject constructor(
    private val store: TokenStore,
    private val refresher: SessionRefresher,
) : Authenticator {

    override fun authenticate(route: Route?, response: Response): Request? {
        if (responseCount(response) >= 2) return null
        if (isAuthRoute(response.request.url.encodedPath)) return null
        val refreshed = runBlocking { refresher.refresh() }
        if (!refreshed) return null
        val token = store.accessToken ?: return null
        return response.request.newBuilder()
            .header("Authorization", "Bearer $token")
            .build()
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null) {
            count += 1
            prior = prior.priorResponse
        }
        return count
    }
}

private fun isAuthRoute(path: String): Boolean =
    path.endsWith("/auth/login") || path.endsWith("/auth/refresh")

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    @Provides
    @Singleton
    fun provideJson(): Json = Json {
        // 实体行字段远多于端侧 DTO，必须忽略未知键；
        // explicitNulls 保持默认 true —— 上报里的 customerId=null 必须真实编码出来，
        // 服务端 zod 是 nullable 但非 optional，缺键会被判 42201。
        ignoreUnknownKeys = true
        coerceInputValues = true
        encodeDefaults = true
    }

    @Provides
    @Singleton
    fun provideOkHttp(
        baseUrl: BaseUrlInterceptor,
        auth: AuthInterceptor,
        authenticator: TokenAuthenticator,
    ): OkHttpClient {
        val logging = HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG) {
                HttpLoggingInterceptor.Level.BASIC
            } else {
                HttpLoggingInterceptor.Level.NONE
            }
            redactHeader("Authorization")
        }
        return OkHttpClient.Builder()
            .addInterceptor(baseUrl)
            .addInterceptor(auth)
            .addInterceptor(logging)
            .authenticator(authenticator)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }

    @Provides
    @Singleton
    fun provideRetrofit(client: OkHttpClient, json: Json): Retrofit = Retrofit.Builder()
        // 占位地址：真实主机由 BaseUrlInterceptor 重写；路径前缀 /api/v1 与服务端一致。
        .baseUrl("http://km-placeholder.invalid/api/v1/")
        .client(client)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()

    @Provides
    @Singleton
    fun provideApiService(retrofit: Retrofit): ApiService = retrofit.create(ApiService::class.java)
}
