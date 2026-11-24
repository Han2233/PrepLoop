interface EnterKey {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode: number;
}

/**
 * Enter sends a chat message and Shift+Enter keeps a line break. Enter that confirms a Chinese
 * IME candidate must not send: browsers flag it as composing or report the legacy key code 229.
 */
export function sendsOnEnter({ key, shiftKey, isComposing, keyCode }: EnterKey) {
  return key === 'Enter' && !shiftKey && !isComposing && keyCode !== 229;
}
