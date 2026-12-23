/** 한국 날짜 yyyy-mm-dd. toISOString만 쓰면 새벽 0~9시에 어제가 된다 */
export const todayKst = (now = Date.now()) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
