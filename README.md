# 飞书假勤应用考勤统计机器人解决方案

本方案实现：企业自建应用访问飞书假勤应用，自动统计本日所有员工的考勤情况（上午/下午打卡），并通过机器人私聊发送汇总报告给指定管理员。报告内容包括：已打卡人数、未打卡人数、未打卡名单。支持 Node.js 环境，自动处理时区、节假日、权限等问题。

---

## 快速运行

1. 进入代码目录并安装依赖：
   ```bash
   cd code
   npm install
   ```

2. 复制 `.env.example` 为 `.env`，并填写飞书应用信息：
   ```env
   APP_ID=cli_xxxxxxxxxxxxxxxx
   APP_SECRET=your_app_secret
   ADMIN_USER_IDS=admin_user_id_1,admin_user_id_2
   ```

3. 手动发送报告：
   ```bash
   npm run morning
   npm run afternoon
   npm run start
   ```

4. 启动定时器：
   ```bash
   npm run schedule
   ```

定时器会每天 10:20 发送上午考勤报告，19:20 发送下午考勤报告。

---

## 步骤一：获取企业自建应用访问凭证

### 操作说明
1. 登录[飞书开发者后台](https://open.feishu.cn/app/)
2. 获取应用的 App ID 和 App Secret
3. 调用[自建应用获取 tenant_access_token](https://go.feishu.cn/s/64m04iONs04)接口，POST `https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal`
   - 请求体参数：
     ```json
     {
       "app_id": "你的App ID",
       "app_secret": "你的App Secret"
     }
     ```
   - 响应字段：
     - `tenant_access_token`：访问凭证
     - `expire`：有效期（秒）

### 参考文档
- [自建应用获取 tenant_access_token](https://go.feishu.cn/s/64m04iONs04)

---

## 步骤二：获取所有考勤组及成员

### 操作说明
1. 调用[查询所有考勤组](https://go.feishu.cn/s/6a2lZAHPg02)接口，GET `https://open.feishu.cn/open-apis/attendance/v1/groups?page_size=50`
   - 响应字段：`group_list`（考勤组列表）

2. 对每个考勤组，调用[查询考勤组下所有成员](https://go.feishu.cn/s/6s-BFpeaU02)接口，GET
   ```
   https://open.feishu.cn/open-apis/attendance/v1/groups/{group_id}/list_user?employee_type=employee_id&dept_type=open_id&member_clock_type=1&page_size=50
   ```
   - 必须包含 `dept_type=open_id` 参数，否则会报 field validation failed 错误
   - 响应字段：`users`（成员列表），`has_more`（是否有更多成员）

### 参考文档
- [查询所有考勤组](https://go.feishu.cn/s/6a2lZAHPg02)
- [查询考勤组下所有成员](https://go.feishu.cn/s/6s-BFpeaU02)

---

## 步骤三：批量查询员工打卡结果

### 操作说明
1. 整理所有需要打卡的员工 `employee_id` 列表（去重）
2. 按每批最多50人，调用[查询打卡结果](https://go.feishu.cn/s/672-ors2o01)接口，POST
   ```
   https://open.feishu.cn/open-apis/attendance/v1/user_tasks/query?employee_type=employee_id&ignore_invalid_users=true&include_terminated_user=false
   ```
   - 请求体参数：
     ```json
     {
       "user_ids": ["emp001", "emp002", ...],
       "check_date_from": "YYYYMMDD",
       "check_date_to": "YYYYMMDD",
       "need_overtime_result": false
     }
     ```
   - 响应字段：`user_task_results`（员工打卡结果列表）

3. 解析每个员工的 `records[0]` 字段，获取实际打卡时间：
   - 上午：`check_in_record.check_time`（秒级时间戳，需转换为东八区北京时间）
   - 下午：`check_out_record.check_time`（秒级时间戳，需转换为东八区北京时间）

### 参考文档
- [查询打卡结果](https://go.feishu.cn/s/672-ors2o01)

---

## 步骤四：打卡状态判断与统计

### 操作说明
1. **上午打卡判断**：
   - 若 `check_in_record` 不存在或 `check_in_result` 为 "Lack" → 未打卡
   - 若 `check_in_result` 为 "NoNeedCheck"、"Travel"、"Leave"、"FieldPunch" → 无需打卡，跳过统计
   - 其他情况 → 已打卡

2. **下午打卡判断**：
   - 若 `check_out_record` 不存在或 `check_out_result` 为 "Lack" → 未打卡
   - 若 `check_out_result` 为 "NoNeedCheck"、"Travel"、"Leave"、"FieldPunch" → 无需打卡，跳过统计
   - 其他情况 → 已打卡

3. 汇总统计：
   - 上午已打卡人数、未打卡人数、未打卡名单
   - 下午已打卡人数、未打卡人数、未打卡名单

4. 时间戳转换（修复时区问题）：
   - 飞书返回的是 UTC 秒级时间戳，需转换为东八区北京时间
   - 推荐代码：
     ```javascript
     function formatTimestampToTime(timestamp) {
       if (!timestamp) return "未打卡";
       const date = new Date(parseInt(timestamp) * 1000);
       const utcHours = date.getUTCHours();
       const localHours = (utcHours + 8) % 24;
       const minutes = date.getUTCMinutes();
       return `${localHours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
     }
     ```

---

## 步骤五：生成并发送考勤统计报告

### 操作说明
1. 按如下格式生成消息内容：
   ```
   📅 YYYY年MM月DD日 考勤统计报告

   1. 上午已打卡：X人（Y人未打卡）
   2. 下午已打卡：X人（Y人未打卡）

   3. 上午未打卡名单：A、B、C
   4. 下午未打卡名单：A、B、C
   ```
2. 调用[发送私聊消息](https://go.feishu.cn/s/64NRVfc0M01)接口，POST
   ```
   https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=user_id
   ```
   - 请求体参数：
     ```json
     {
       "receive_id": "管理员user_id",
       "content": "{\"text\": \"消息内容\"}",
       "msg_type": "text"
     }
     ```
   - 响应字段：`code`为0表示成功，230013表示机器人无权限向该用户发送消息

3. 若遇到 230013 错误（Bot has NO availability to this user），需在飞书开发者后台将管理员添加到应用的可用范围，参考[配置应用可用范围](https://go.feishu.cn/s/63g3FAPNE01)。

---

## 步骤六：健壮性与异常处理

1. **接口错误处理**：
   - 打卡查询接口返回 `code != 0`，需终止任务并记录日志
   - 消息发送接口返回 `code == 230013`，提示管理员配置可用范围

2. **名单过长处理**：
   - 若未打卡名单过长，建议只显示前20人，后续用“...等X人”表示

3. **员工状态过滤**：
   - 排除离职员工、无效员工、无需打卡员工

4. **时区统一**：
   - 所有时间均按东八区（北京时间）显示

---

## 总结

本方案实现了企业自建应用自动统计本日考勤情况，并通过机器人私聊发送汇总报告。核心流程包括：获取访问凭证、查询考勤组及成员、批量查询打卡结果、判断打卡状态、生成统计报告、发送消息。所有接口调用、参数、权限、异常处理均严格按飞书开放平台官方文档执行，确保功能稳定、数据准确、时区无误。

**预期效果**：管理员每天可收到一份格式规范的考勤统计报告，内容包括上午/下午已打卡人数、未打卡人数、未打卡名单，支持节假日自动跳过，时区准确，异常情况有详细提示。
