const { main } = require("./main");

const schedules = [
  { label: "上午考勤统计", reportType: "morning", hour: 10, minute: 20 },
  { label: "下午考勤统计", reportType: "afternoon", hour: 19, minute: 20 },
];

let isRunning = false;

function formatDateTime(date) {
  return date.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
}

function getNextRun() {
  const now = new Date();

  return schedules
    .map((schedule) => {
      const runAt = new Date(now);
      runAt.setHours(schedule.hour, schedule.minute, 0, 0);

      if (runAt <= now) {
        runAt.setDate(runAt.getDate() + 1);
      }

      return { ...schedule, runAt };
    })
    .sort((a, b) => a.runAt.getTime() - b.runAt.getTime())[0];
}

async function runSchedule(schedule) {
  if (isRunning) {
    console.log(`[${formatDateTime(new Date())}] 上一次任务还在执行，跳过本次 ${schedule.label}`);
    return;
  }

  isRunning = true;
  console.log(`[${formatDateTime(new Date())}] 开始发送${schedule.label}`);

  try {
    await main(schedule.reportType);
    console.log(`[${formatDateTime(new Date())}] ${schedule.label}发送完成`);
  } catch (error) {
    console.error(`[${formatDateTime(new Date())}] ${schedule.label}发送失败:`, error.message);
  } finally {
    isRunning = false;
  }
}

function scheduleNextRun() {
  const nextRun = getNextRun();
  const delay = nextRun.runAt.getTime() - Date.now();

  console.log(`下一次发送: ${nextRun.label}，时间: ${formatDateTime(nextRun.runAt)}`);

  setTimeout(async () => {
    await runSchedule(nextRun);
    scheduleNextRun();
  }, delay);
}

console.log("考勤统计定时器已启动：每天 10:20 发送上午报告，19:20 发送下午报告");
scheduleNextRun();
