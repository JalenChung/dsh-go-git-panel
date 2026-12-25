// 中英文文案：跟随 App 语言设置。
// 视图 / 数据 / 动作 / 状态条入口都会先 setLocale，之后 L('中文', 'English') 取对应文案。
let locale = 'zh'

export function setLocale(l) {
  if (typeof l === 'string' && l !== '') locale = l
}

export function getLocale() {
  return locale
}

export function isZh() {
  return !locale.toLowerCase().startsWith('en')
}

// 取文案：L('中文', 'English')
export function L(zh, en) {
  return isZh() ? zh : en
}
