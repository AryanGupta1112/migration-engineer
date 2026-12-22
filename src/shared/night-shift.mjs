const runIdPattern=/^(?:ankidroid-queue|diary)-\d{14,17}$/;

export function isSafeNightShiftId(value){
  return typeof value==='string'&&runIdPattern.test(value);
}
