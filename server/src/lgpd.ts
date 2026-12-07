// LGPD — constantes e regras de idade/consentimento do FinFo.
//
// FONTE ÚNICA da versão da política e do encarregado (DPO): nenhum outro
// arquivo do servidor (e nenhum código do cliente) pode hardcodar esses
// valores. O servidor carimba a versão vigente no consentimento
// (consent_version) e a expõe ao cliente via stateResponse.lgpd — o
// cliente nunca decide sozinho qual versão registrar.

/** Versão vigente da Política de Privacidade e dos Termos de Uso. */
export const LGPD_POLICY_VERSION = "1.0";

/** Encarregado pelo tratamento de dados pessoais (DPO). */
export const DPO_NAME = "Allef Oliveira";
export const DPO_EMAIL = "allef.oliveira.silva@gmail.com";

/** Idade mínima para criar conta no FinFo. */
export const LGPD_MINIMUM_AGE_YEARS = 18;

export const LGPD_CONSENT_REQUIRED_MESSAGE =
  "Você precisa aceitar a Política de Privacidade e os Termos de Uso para criar a conta.";

export const LGPD_UNDERAGE_MESSAGE =
  "Você precisa ter 18 anos ou mais para criar uma conta no FinFo.";

/** Idade em anos completos na data `nowMs` para quem nasceu em `dateOfBirthMs`. */
export function ageInYears(dateOfBirthMs: number, nowMs: number = Date.now()): number {
  const birth = new Date(dateOfBirthMs);
  const now = new Date(nowMs);
  let age = now.getFullYear() - birth.getFullYear();
  const monthDiff = now.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) age -= 1;
  return age;
}

/** Valida um pedido de consentimento LGPD no servidor (nunca confia no
 * cliente): exige os dois aceites e 18 anos ou mais, calculados a partir
 * da data de nascimento. Lança o erro em pt-BR que o cliente exibe. */
export function validateLgpdConsent(args: {
  dateOfBirth?: number | null;
  acceptedPrivacy?: boolean | null;
  acceptedTerms?: boolean | null;
}): { dateOfBirth: number } {
  if (args.acceptedPrivacy !== true || args.acceptedTerms !== true) {
    throw new Error(LGPD_CONSENT_REQUIRED_MESSAGE);
  }
  const dob = args.dateOfBirth;
  if (typeof dob !== "number" || !Number.isFinite(dob) || dob <= 0 || dob > Date.now()) {
    throw new Error("Informe sua data de nascimento.");
  }
  if (ageInYears(dob) < LGPD_MINIMUM_AGE_YEARS) {
    throw new Error(LGPD_UNDERAGE_MESSAGE);
  }
  return { dateOfBirth: dob };
}

/** Campos LGPD de uma linha de `users` (ver server/src/schema.ts). */
export type LgpdUserFields = {
  dateOfBirth: number | null;
  consentPrivacyAt: number | null;
  consentTermsAt: number | null;
  consentVersion: string | null;
};

/** true quando a conta ainda não registrou idade + consentimento e
 * precisa passar pela tela de aceite antes de entrar no app. Contas
 * legadas (campos null) caem aqui — nunca são apagadas por isso. */
export function needsLgpdConsent(user: LgpdUserFields | null | undefined): boolean {
  if (!user) return false;
  return (
    user.dateOfBirth === null ||
    user.consentPrivacyAt === null ||
    user.consentTermsAt === null ||
    user.consentVersion === null
  );
}

/** Registro de consentimento da conta, como vai para o cliente. */
export function lgpdConsentInfo(user: LgpdUserFields | null | undefined): {
  privacyAt: string | null;
  termsAt: string | null;
  version: string | null;
} | null {
  if (!user || user.consentPrivacyAt === null || user.consentTermsAt === null) return null;
  return {
    privacyAt: new Date(user.consentPrivacyAt).toISOString(),
    termsAt: new Date(user.consentTermsAt).toISOString(),
    version: user.consentVersion,
  };
}
