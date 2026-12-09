# =============================================================================
# 客户资料页改造（企查查模板）端到端冒烟
#   前置：容器栈已起（api/ws/scheduler/nginx/mysql/redis），测试账号已写入
#        （tests/local_seed_users.sql：admin_test / sales1，密码 Test@12345）。
#   运行：pwsh -File tests/customer_template_smoke.ps1
#   覆盖：模板列落库（工商四列）/ 逐行失败不整批拒绝 / 列表业务员姓名 /
#        详情工商字段与明文手机号 / 日期不因时区偏移。
# =============================================================================

$ErrorActionPreference = 'Stop'
$Base = 'http://127.0.0.1:8443/api/v1'
$script:Pass = 0
$script:Fail = 0
$script:Results = @()

function Call-Api {
  param([string]$Method, [string]$Path, [string]$Token, $Body)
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
  $raw = $null
  for ($attempt = 1; $attempt -le 5; $attempt++) {
    Start-Sleep -Milliseconds 1200   # nginx /api 限流 60r/m
    try {
      $raw = (Invoke-WebRequest @params -UseBasicParsing).Content
      break
    } catch {
      $status = $_.Exception.Response.StatusCode.value__
      if ($status -eq 429 -and $attempt -lt 5) {
        Write-Host "  (429 限流，重试 $attempt/5)" -ForegroundColor DarkYellow
        Start-Sleep -Seconds 5
        continue
      }
      throw
    }
  }
  return $raw | ConvertFrom-Json
}

function Check {
  param([string]$Name, [bool]$Ok, [string]$Detail = '')
  if ($Ok) { $script:Pass++; $script:Results += "PASS  $Name" }
  else { $script:Fail++; $script:Results += "FAIL  $Name  => $Detail" }
}

Write-Host "=== 1. 登录 ===" -ForegroundColor Cyan
$login = Call-Api POST '/auth/login' $null @{ account = 'admin_test'; password = 'Test@12345' }
Check 'admin 登录 code=0' ($login.code -eq 0) ($login | ConvertTo-Json -Compress)
$token = $login.data.accessToken

Write-Host "=== 2. 按企查查模板导入（含一行脏数据） ===" -ForegroundColor Cyan
$randPhone = "138{0}" -f (Get-Random -Minimum 10000000 -Maximum 99999999)
$jobId = "tpl-$([guid]::NewGuid())"
$imp = Call-Api POST '/customers/import' $token @{
  importJobId = $jobId
  rows        = @(
    # 企查查附件样例行（更多电话为「-」）
    @{
      company           = '衡阳市弘湘产业更新发展有限责任公司'
      name              = '肖高柱'
      establishDate     = '2024-05-20'
      registeredAddress = '湖南省衡阳市高新区华新大道11号C2栋306室'
      registeredZip     = '421001'
      phone             = '18173403798'
      morePhones        = '-'
    },
    # 随机手机号行（避免与既有数据查重），更多电话给真实号码
    @{
      company           = '模板验证公司'
      name              = '李四'
      establishDate     = '2019/12/31'
      registeredAddress = '某市某区 2 号'
      registeredZip     = '010000'
      phone             = $randPhone
      morePhones        = '13900010003'
    },
    # 脏数据：有效手机号为「-」，应逐行失败而非整批 422
    @{ company = '脏数据公司'; name = '王五'; phone = '-'; remark = '' }
  )
}
Check 'import code=0' ($imp.code -eq 0) ($imp | ConvertTo-Json -Compress -Depth 6)
Check 'created=2' ($imp.data.created -eq 2) ($imp | ConvertTo-Json -Compress -Depth 6)
Check 'failed=1 且为手机号非法' ($imp.data.failed.Count -eq 1 -and $imp.data.failed[0].reason -eq '有效手机号格式非法') ($imp | ConvertTo-Json -Compress -Depth 6)
$idSample = $imp.data.customerIds[0]
$idRandom = $imp.data.customerIds[1]
Write-Host "  样例行 id=$idSample 随机行 id=$idRandom phone=$randPhone"

Write-Host "=== 3. 列表：业务员姓名 / 状态原值 ===" -ForegroundColor Cyan
$list = Call-Api GET '/customers?page=1&pageSize=50' $token $null
Check 'list code=0' ($list.code -eq 0) ($list | ConvertTo-Json -Compress -Depth 4)
$rowRandom = $list.data | Where-Object { $_.id -eq $idRandom } | Select-Object -First 1
Check '未分配客户 ownerName=null' ($null -ne $rowRandom -and $null -eq $rowRandom.ownerName) ($rowRandom | ConvertTo-Json -Compress)
Check '列表仍返回 version（抢领/分配乐观锁）' ($null -ne $rowRandom -and $null -ne $rowRandom.version) ($rowRandom | ConvertTo-Json -Compress)

Write-Host "=== 4. 分配给 sales1(102) → 列表显示姓名 ===" -ForegroundColor Cyan
$assign = Call-Api POST "/customers/$idRandom/assign" $token @{
  assigneeId = 102
  version    = $rowRandom.version
}
Check 'assign code=0' ($assign.code -eq 0) ($assign | ConvertTo-Json -Compress)
$list2 = Call-Api GET '/customers?page=1&pageSize=50' $token $null
$rowAfter = $list2.data | Where-Object { $_.id -eq $idRandom } | Select-Object -First 1
Check '业务员列返回姓名「业务员甲」' ($rowAfter.ownerName -eq '业务员甲') ($rowAfter | ConvertTo-Json -Compress)
Check '分配后状态=ASSIGNED' ($rowAfter.status -eq 'ASSIGNED') ($rowAfter | ConvertTo-Json -Compress)

Write-Host "=== 5. 详情：工商四列 + 明文手机号 ===" -ForegroundColor Cyan
$detail = Call-Api GET "/customers/$idSample" $token $null
Check 'detail code=0' ($detail.code -eq 0) ($detail | ConvertTo-Json -Compress -Depth 4)
$d = $detail.data
Check '成立日期=2024-05-20（无时区偏移）' ($d.establishDate -eq '2024-05-20') ($d | ConvertTo-Json -Compress)
Check '注册地址正确' ($d.registeredAddress -eq '湖南省衡阳市高新区华新大道11号C2栋306室') ($d | ConvertTo-Json -Compress)
Check '注册地址邮编=421001' ($d.registeredZip -eq '421001') ($d | ConvertTo-Json -Compress)
Check '更多电话「-」落库为 null' ($null -eq $d.morePhones) ($d | ConvertTo-Json -Compress)
Check 'ADMIN 明文手机号=18173403798' ($d.phonePlain -eq '18173403798') ($d | ConvertTo-Json -Compress)
Check '详情含业务员姓名字段' ($null -ne $d.PSObject.Properties['ownerName']) ($d | ConvertTo-Json -Compress)

$detail2 = Call-Api GET "/customers/$idRandom" $token $null
Check '邮编保留前导 0（010000）' ($detail2.data.registeredZip -eq '010000') ($detail2.data | ConvertTo-Json -Compress)
Check '更多电话保留多号码原文' ($detail2.data.morePhones -eq '13900010003') ($detail2.data | ConvertTo-Json -Compress)
Check '日期 2019/12/31 规范化为 2019-12-31' ($detail2.data.establishDate -eq '2019-12-31') ($detail2.data | ConvertTo-Json -Compress)

Write-Host "=== 6. SALES 看不到明文 ===" -ForegroundColor Cyan
$salesLogin = Call-Api POST '/auth/login' $null @{ account = 'sales1'; password = 'Test@12345' }
$salesToken = $salesLogin.data.accessToken
$salesDetail = Call-Api GET "/customers/$idRandom" $salesToken $null
Check 'SALES 明文为 null' ($null -eq $salesDetail.data.phonePlain) ($salesDetail.data | ConvertTo-Json -Compress)

Write-Host ""
$script:Results | ForEach-Object { Write-Host $_ }
Write-Host ""
Write-Host ("=== 合计 PASS={0} FAIL={1} ===" -f $script:Pass, $script:Fail) -ForegroundColor Cyan
if ($script:Fail -gt 0) { exit 1 }
