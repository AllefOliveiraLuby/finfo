// Atributos de formulário lidos dos mesmos limites que o servidor impõe
// (mesmos valores dos schemas Zod em server/src/actions.ts).
//
// No espaço Hatch isso vinha do macro `actionFields` do SDK; no standalone
// é esta tabela manual — se um limite mudar no servidor, atualize aqui
// também. São só atributos de <input> (name, maxLength, required…).
type FieldProps = {
  name: string;
  type?: string;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  step?: number | string;
  required?: boolean;
};

export const FIELDS = {
  sendMessage: { text: { name: "text", maxLength: 2000 } },
  sendPv: { text: { name: "text", minLength: 1, maxLength: 2000, required: true } },
  updateNickStyle: {
    statusText: { name: "statusText", maxLength: 110 },
    avatarUrl: { name: "avatarUrl", type: "url", maxLength: 450000 },
  },
  setAvatar: {
    avatarUrl: { name: "avatarUrl", type: "url", maxLength: 450000 },
  },
  createGroup: { name: { name: "name", minLength: 1, maxLength: 60, required: true } },
  joinByInvite: { code: { name: "code", minLength: 1, maxLength: 40, required: true } },
  saveRoom: { name: { name: "name", minLength: 1, maxLength: 60, required: true } },
  createTag: { name: { name: "name", minLength: 1, maxLength: 30, required: true } },
  createTrade: {
    coinsOffered: { name: "coinsOffered", type: "number", step: 1, min: 0, max: 1000000, required: true },
  },
  loginAccount: {
    identifier: { name: "identifier", minLength: 1, maxLength: 120, required: true },
    password: { name: "password", minLength: 1, maxLength: 72, required: true },
  },
  registerAccount: {
    displayName: { name: "displayName", minLength: 2, maxLength: 40, required: true },
    username: { name: "username", minLength: 3, maxLength: 20, required: true },
    email: { name: "email", type: "email", maxLength: 120, required: true },
    password: { name: "password", minLength: 6, maxLength: 72, required: true },
    // LGPD: data de nascimento (input type=date) + os dois aceites.
    dateOfBirth: { name: "dateOfBirth", type: "date", required: true },
  },
  confirmLgpdConsent: {
    dateOfBirth: { name: "dateOfBirth", type: "date", required: true },
  },
  changePassword: {
    currentPassword: { name: "currentPassword", minLength: 1, maxLength: 72, required: true },
    newPassword: { name: "newPassword", minLength: 6, maxLength: 72, required: true },
  },
  updateDisplayName: {
    displayName: { name: "displayName", minLength: 1, maxLength: 30, required: true },
  },
} satisfies Record<string, Record<string, FieldProps>>;
