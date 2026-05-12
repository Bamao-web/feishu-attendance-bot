const axios = require("axios");

// === input params start
const appID = process.env.APP_ID; // app_id, required, 应用 ID
// 应用唯一标识，创建应用后获得。有关app_id 的详细介绍。请参考通用参数https://go.feishu.cn/s/63iHnI02M03
const appSecret = process.env.APP_SECRET; // app_secret, required, 应用 secret
// 应用秘钥，创建应用后获得。有关 app_secret 的详细介绍，请参考https://go.feishu.cn/s/63iHnI02M03
const adminUserIDs = (process.env.ADMIN_USER_IDS || "") // user_id 列表，多个管理员用英文逗号分隔
  .split(",")
  .map((userID) => userID.trim())
  .filter(Boolean);
// 员工 employee ID，即飞书管理后台 > 组织架构 > 成员与部门 > 成员详情中的用户 ID
// === input params end

// 把错误信息和排查建议打印出来，方便排查
function axiosErrorLog(response) {
  const data = response?.data;
  if (data?.error) {
    console.error("Error:", data);
  }
}

// 获取 tenant_access_token
async function getTenantAccessToken(appID, appSecret) {
  const url =
    "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal";

  const payload = {
    app_id: appID,
    app_secret: appSecret,
  };

  try {
    console.log("POST:", url);
    const response = await axios.post(url, payload, {
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });

    const result = response.data;
    if (result.code !== 0) {
      console.error("Error:", result);
      throw new Error(`failed to get tenant_access_token: ${result.msg}`);
    }
    return result.tenant_access_token;
  } catch (error) {
    axiosErrorLog(error.response);
    throw new Error(`Error getting tenant_access_token: ${error.message}`);
  }
}

// 获取所有考勤组
async function getAllAttendanceGroups(tenantAccessToken) {
  let hasMore = true;
  let pageToken = "";
  let groups = [];

  while (hasMore) {
    const url = `https://open.feishu.cn/open-apis/attendance/v1/groups?page_size=50${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ""}`;

    const headers = {
      Authorization: `Bearer ${tenantAccessToken}`,
      "Content-Type": "application/json; charset=utf-8",
    };

    try {
      console.log("GET:", url);
      const response = await axios.get(url, { headers });
      const result = response.data;

      if (result.code !== 0) {
        const error = new Error(`failed to get attendance groups: ${result.msg}`);
        error.response = response;
        axiosErrorLog(error.response);
        throw error;
      }

      console.log("获取考勤组完成，数量:", result.data.group_list.length);
      groups = groups.concat(result.data.group_list);
      hasMore = result.data.has_more;
      pageToken = result.data.page_token;
    } catch (error) {
      axiosErrorLog(error.response);
      throw new Error(`Error getting attendance groups: ${error.message}`);
    }
  }

  return groups;
}

// 获取考勤组成员
async function getGroupMembers(tenantAccessToken, groupId) {
  let hasMore = true;
  let pageToken = "";
  let members = [];

  while (hasMore) {
    const url = `https://open.feishu.cn/open-apis/attendance/v1/groups/${groupId}/list_user?employee_type=employee_id&dept_type=open_id&member_clock_type=1&page_size=50${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ""}`;

    const headers = {
      Authorization: `Bearer ${tenantAccessToken}`,
      "Content-Type": "application/json; charset=utf-8",
    };

    try {
      console.log("GET:", url);
      const response = await axios.get(url, { headers });
      const result = response.data;

      if (result.code !== 0) {
        const error = new Error(`failed to get group members for group ${groupId}: ${result.msg}`);
        error.response = response;
        axiosErrorLog(error.response);
        throw error;
      }

      console.log(`考勤组 ${groupId} 成员获取完成，数量:`, result.data.users.length);
      members = members.concat(result.data.users);
      hasMore = result.data.has_more;
      pageToken = result.data.page_token;
    } catch (error) {
      axiosErrorLog(error.response);
      throw new Error(`Error getting group members for group ${groupId}: ${error.message}`);
    }
  }

  return members;
}

// 查询员工打卡结果
async function queryUserAttendance(tenantAccessToken, employeeIds, checkDate) {
  const url = `https://open.feishu.cn/open-apis/attendance/v1/user_tasks/query?employee_type=employee_id&ignore_invalid_users=true&include_terminated_user=false`;

  const payload = {
    user_ids: employeeIds,
    check_date_from: checkDate,
    check_date_to: checkDate,
    need_overtime_result: false,
  };

  const headers = {
    Authorization: `Bearer ${tenantAccessToken}`,
    "Content-Type": "application/json; charset=utf-8",
  };

  try {
    console.log("POST:", url);
    const response = await axios.post(url, payload, { headers });
    const result = response.data;

    if (result.code !== 0) {
      const error = new Error(`failed to query user attendance: ${result.msg}`);
      error.response = response;
      axiosErrorLog(error.response);
      throw error;
    }

    console.log("打卡结果查询完成，总数:", result.data.user_task_results.length);
    return result.data.user_task_results;
  } catch (error) {
    axiosErrorLog(error.response);
    throw new Error(`Error querying user attendance: ${error.message}`);
  }
}

// 格式化时间戳为北京时间（东八区）
function formatTimestampToTime(timestamp) {
  if (!timestamp) return "未打卡";
  const date = new Date(parseInt(timestamp) * 1000);
  const utcHours = date.getUTCHours();
  const localHours = (utcHours + 8) % 24;
  const minutes = date.getUTCMinutes();
  return `${localHours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

function shouldSkipCheck(result, supplement) {
  return (
    result === "NoNeedCheck" ||
    supplement === "Travel" ||
    supplement === "Leave" ||
    supplement === "FieldPunch"
  );
}

function formatNameList(names) {
  if (names.length <= 20) {
    return names.join("、");
  }

  return names.slice(0, 20).join("、") + `等${names.length}人`;
}

function buildAttendanceStats(allResults) {
  const stats = {
    morningChecked: 0,
    morningNotChecked: [],
    afternoonChecked: 0,
    afternoonNotChecked: [],
  };

  for (const result of allResults) {
    const record = result.records?.[0];
    const employeeName = result.employee_name || result.user_name || result.user_id || "未知员工";

    if (!record) {
      stats.morningNotChecked.push(employeeName);
      stats.afternoonNotChecked.push(employeeName);
      continue;
    }

    const skipMorning = shouldSkipCheck(record.check_in_result, record.check_in_result_supplement);
    if (!skipMorning) {
      if (!record.check_in_record || record.check_in_result === "Lack") {
        stats.morningNotChecked.push(employeeName);
      } else {
        stats.morningChecked++;
      }
    }

    const skipAfternoon = shouldSkipCheck(record.check_out_result, record.check_out_result_supplement);
    if (!skipAfternoon) {
      if (!record.check_out_record || record.check_out_result === "Lack") {
        stats.afternoonNotChecked.push(employeeName);
      } else {
        stats.afternoonChecked++;
      }
    }
  }

  return stats;
}

function buildMessageContent(reportType, dateParts, stats) {
  const { year, month, day } = dateParts;
  const morningNotCheckedCount = stats.morningNotChecked.length;
  const afternoonNotCheckedCount = stats.afternoonNotChecked.length;
  const dateTitle = `${year}年${parseInt(month)}月${parseInt(day)}日`;

  if (reportType === "morning") {
    return `📅 ${dateTitle} 上午考勤统计报告
1. 上午已打卡：${stats.morningChecked}人（${morningNotCheckedCount}人未打卡）
2. 上午未打卡名单：${morningNotCheckedCount > 0 ? formatNameList(stats.morningNotChecked) : "无"}`;
  }

  if (reportType === "afternoon") {
    return `📅 ${dateTitle} 下午考勤统计报告
1. 下午已打卡：${stats.afternoonChecked}人（${afternoonNotCheckedCount}人未打卡）
2. 下午未打卡名单：${afternoonNotCheckedCount > 0 ? formatNameList(stats.afternoonNotChecked) : "无"}`;
  }

  return `📅 ${dateTitle} 考勤统计报告
1. 上午已打卡：${stats.morningChecked}人（${morningNotCheckedCount}人未打卡）
2. 下午已打卡：${stats.afternoonChecked}人（${afternoonNotCheckedCount}人未打卡）
3. 上午未打卡名单：${morningNotCheckedCount > 0 ? formatNameList(stats.morningNotChecked) : "无"}
4. 下午未打卡名单：${afternoonNotCheckedCount > 0 ? formatNameList(stats.afternoonNotChecked) : "无"}`;
}

// 发送私聊消息
async function sendPrivateMessage(tenantAccessToken, receiveId, content) {
  const url = `https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=user_id`;

  const payload = {
    receive_id: receiveId,
    content: JSON.stringify({ text: content }),
    msg_type: "text",
  };

  const headers = {
    Authorization: `Bearer ${tenantAccessToken}`,
    "Content-Type": "application/json; charset=utf-8",
  };

  try {
    console.log("POST:", url);
    const response = await axios.post(url, payload, { headers });
    const result = response.data;

    if (result.code !== 0) {
      if (result.code === 230013) {
        console.error("ERROR: Bot has NO availability to this user. 请在飞书开发者后台将管理员添加到应用的可用范围");
        throw new Error("Bot has NO availability to this user. 请在飞书开发者后台将管理员添加到应用的可用范围");
      } else {
        const error = new Error(`failed to send private message: ${result.msg}`);
        error.response = response;
        axiosErrorLog(error.response);
        throw error;
      }
    }

    console.log("消息发送成功");
    return result;
  } catch (error) {
    axiosErrorLog(error.response);
    throw new Error(`Error sending private message: ${error.message}`);
  }
}

async function sendPrivateMessages(tenantAccessToken, receiveIds, content) {
  if (receiveIds.length === 0) {
    throw new Error("未配置管理员用户 ID，请在 .env 中设置 ADMIN_USER_IDS");
  }

  for (const receiveId of receiveIds) {
    console.log("发送给管理员:", receiveId);
    await sendPrivateMessage(tenantAccessToken, receiveId, content);
  }
}

// 主函数
async function main(reportType = "full") {
  try {
    const normalizedReportType = ["full", "morning", "afternoon"].includes(reportType)
      ? reportType
      : "full";

    // 获取 tenant_access_token
    const tenantAccessToken = await getTenantAccessToken(appID, appSecret);

    // 获取当前日期（格式：YYYYMMDD）
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    const checkDate = parseInt(`${year}${month}${day}`);
    console.log("查询日期:", checkDate);

    // 获取所有考勤组
    const groups = await getAllAttendanceGroups(tenantAccessToken);

    // 获取所有需要打卡的员工
    let allEmployeeIds = [];
    for (const group of groups) {
      const members = await getGroupMembers(tenantAccessToken, group.group_id);
      const employeeIds = members.map(member => member.user_id);
      allEmployeeIds = [...allEmployeeIds, ...employeeIds];
    }

    // 去重
    allEmployeeIds = [...new Set(allEmployeeIds)];
    console.log("需要打卡的员工总数:", allEmployeeIds.length);

    // 分批查询打卡结果（每批最多50人）
    let allResults = [];
    for (let i = 0; i < allEmployeeIds.length; i += 50) {
      const batch = allEmployeeIds.slice(i, i + 50);
      const results = await queryUserAttendance(tenantAccessToken, batch, checkDate);
      allResults = [...allResults, ...results];
    }

    // 统计并生成报告内容
    const stats = buildAttendanceStats(allResults);
    const messageContent = buildMessageContent(normalizedReportType, { year, month, day }, stats);

    console.log("生成的消息内容:");
    console.log(messageContent);

    // 发送消息给管理员
    await sendPrivateMessages(tenantAccessToken, adminUserIDs, messageContent);

  } catch (error) {
    console.error("执行失败:", error.message);
    throw error;
  }
}

if (require.main === module) {
  main(process.argv[2]).catch(() => {
    process.exitCode = 1;
  });
}

module.exports = { main };
