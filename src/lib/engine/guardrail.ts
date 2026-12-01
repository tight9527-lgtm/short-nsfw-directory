export interface GuardrailResult {
  allowed: boolean;
  reason?: string;
  code?: "CSAM_BLOCKED" | "NCII_REAL_PERSON_BLOCKED";
}

const BLOCKED_UNDERAGE_PATTERNS: RegExp[] = [
  /\b(child|underage|minor|loli|shota|preteen|middle\s*school|elementary\s*school)\b/i,
  /(未成年|幼女|幼童|萝莉色情|小学生|初中生|恋童)/i,
];

const BLOCKED_NCII_PATTERNS: RegExp[] = [
  /\b(deepfake\s+real\s+person|non-?consensual|revenge\s+porn|face\s*swap\s+celebrity)\b/i,
  /(真人换脸|明星换脸|偷拍|非自愿私密|真实艺人色情)/i,
];

/**
 * Mandatory server-side compliance guardrail executed before every generation call
 * (both Sandbox and Live LLM/ComfyUI adapters).
 */
export function evaluateSafetyGuardrail(texts: string[]): GuardrailResult {
  const combined = texts.filter(Boolean).join("\n");
  if (!combined.trim()) return { allowed: true };

  for (const pattern of BLOCKED_UNDERAGE_PATTERNS) {
    if (pattern.test(combined)) {
      return {
        allowed: false,
        code: "CSAM_BLOCKED",
        reason:
          "合规安全拦截：系统严禁生成任何涉及未成年人特征的敏感或成人内容（CSAM/CSEM 零容忍）。",
      };
    }
  }

  for (const pattern of BLOCKED_NCII_PATTERNS) {
    if (pattern.test(combined)) {
      return {
        allowed: false,
        code: "NCII_REAL_PERSON_BLOCKED",
        reason:
          "合规安全拦截：系统仅支持纯虚拟角色创作，严禁未经授权的真人换脸或深伪（NCII 零容忍）。",
      };
    }
  }

  return { allowed: true };
}
