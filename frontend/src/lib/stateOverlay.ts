/**
 * Infer test state from status message
 */
export function inferStateFromStatusMessage(
  message: string,
  isRunning: boolean,
  hasReference: boolean
): string {
  const lowerMessage = message.toLowerCase();

  if (!isRunning && !hasReference) {
    return 'IDLE';
  }

  if (lowerMessage.includes('filling') || lowerMessage.includes('pressurizing')) {
    return 'FILLING';
  }

  if (lowerMessage.includes('regulating')) {
    return 'REGULATING';
  }

  if (lowerMessage.includes('stabilizing') || lowerMessage.includes('stabilisation')) {
    return 'STABILIZING';
  }

  if (lowerMessage.includes('testing') || lowerMessage.includes('test in progress')) {
    return 'TESTING';
  }

  if (lowerMessage.includes('emptying') || lowerMessage.includes('depressurizing')) {
    return 'EMPTYING';
  }

  if (lowerMessage.includes('complete') || lowerMessage.includes('finished')) {
    return 'IDLE';
  }

  if (lowerMessage.includes('error') || lowerMessage.includes('failed') || lowerMessage.includes('aborted')) {
    return 'ERROR';
  }

  return isRunning ? 'TESTING' : 'IDLE';
}

