// Cargos do servidor: a lista e o editor lado a lado. Tudo o que se muda aqui
// fica num rascunho por cima do estado do servidor; a barra de baixo salva ou
// desfaz de uma vez. Quem edita vê a cor no chat e na lista de membros na hora
// (onPreview); os outros só depois de salvar.
import { useDeferredValue, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AvatarBadge, ROLE_PERMISSION_LABELS, ROLE_PERMISSION_LABEL_BY_KEY, baseMemberName, btnGhost, btnPrimary, inputCls, type Group, type RolePreview } from "./App";
import { ColorField } from "./appearance";
import { nameInk } from "./name-themes";
import { IconEye, IconLock, IconPlus, IconShield, IconTrash } from "./icons";

const PERMISSION_GROUPS: { title: string; keys: string[]; note?: string }[] = [
  { title: "Servidor", keys: ["viewChannel", "manageChannels", "manageRoles", "manageExpressions", "viewAuditLog", "manageWebhooks", "manageGroup", "viewAnalytics"] },
  { title: "Pessoas", keys: ["createInvite", "kick", "ban", "timeout"] },
  {
    title: "Canais de texto",
    keys: ["sendMessages", "sendMessagesInThreads", "createPublicThreads", "createPrivateThreads", "embedLinks", "attachFiles", "addReactions", "useExternalEmojis", "useExternalStickers", "mentionEveryone", "mentionRoles", "manageMessages", "pinMessages", "bypassSlowmode", "manageThreads", "readMessageHistory", "sendTTSMessages", "sendVoiceMessages", "createPolls"],
  },
  { title: "Canais de voz", keys: ["connect", "speak", "video", "useSoundboard", "useVoiceActivity", "prioritySpeaker", "muteMembers", "deafenMembers", "moveMembers"] },
  { title: "Apps e eventos", keys: ["useApplicationCommands", "manageEvents"] },
  { title: "Avançado", keys: ["administrator"], note: "Administrador tem todas as permissões e ignora qualquer restrição de canal, igual ao dono do servidor." },
];
const GROUPED = new Set(PERMISSION_GROUPS.flatMap((g) => g.keys));
const OTHER_KEYS = ROLE_PERMISSION_LABELS.map((p) => p.key).filter((k) => !GROUPED.has(k));
if (OTHER_KEYS.length > 0) PERMISSION_GROUPS.push({ title: "Outras", keys: OTHER_KEYS });

const DEFAULT_COLOR = "#99aab5";
const SWATCHES = [
  DEFAULT_COLOR, "#1abc9c", "#2ecc71", "#3498db", "#9b59b6", "#e91e63", "#f1c40f",
  "#e67e22", "#e74c3c", "#95a5a6", "#607d8b", "#11806a", "#1f8b4c", "#206694",
  "#71368a", "#ad1457", "#c27c0e", "#a84300", "#992d22", "#979c9f", "#546e7a",
];
const EVERYONE = "@everyone";

type Role = Group["roles"][number];
type RoleFields = Pick<Role, "name" | "color" | "hoist" | "mentionable">;
type RoleEdit = Partial<RoleFields> & { permissions?: Record<string, boolean> };
interface Draft {
  created: Role[];
  edits: Record<string, RoleEdit>;
  /** cargo -> membro -> tem ou não */
  members: Record<string, Record<string, boolean>>;
  order: string[] | null;
  everyone: string[] | null;
}
const EMPTY: Draft = { created: [], edits: {}, members: {}, order: null, everyone: null };

export interface RoleActions {
  create: (args: RoleFields & { permissions: Record<string, boolean> }) => Promise<{ roleId: string }>;
  update: (args: { roleId: string } & Partial<RoleFields>) => Promise<unknown>;
  setPermissions: (args: { roleId: string; permissions: Record<string, boolean> }) => Promise<unknown>;
  setEveryone: (args: { permissions: string[] }) => Promise<unknown>;
  assign: (args: { roleId: string; memberId: string; assign: boolean }) => Promise<unknown>;
  reorder: (args: { roleIds: string[] }) => Promise<unknown>;
  remove: (args: { roleId: string }) => Promise<unknown>;
}

const byPosition = (roles: Role[]) => [...roles].sort((a, b) => a.position - b.position);
const onKeys = (p: Record<string, boolean>) => Object.keys(p).filter((k) => p[k]).sort().join();
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** O servidor com o rascunho por cima. */
function withDraft(group: Group, d: Draft) {
  let roles = [...byPosition(group.roles), ...d.created].map((r) => ({ ...r, ...d.edits[r.id] }));
  if (d.order) {
    const at = (id: string) => (d.order!.indexOf(id) + 1 || d.order!.length + 1);
    roles = roles.sort((a, b) => at(a.id) - at(b.id));
  }
  const known = new Set(roles.map((r) => r.id));
  const roleIds: Record<string, string[]> = {};
  for (const m of group.members) {
    const ids = new Set(m.roleIds);
    for (const [roleId, who] of Object.entries(d.members)) {
      if (who[m.id] === true && known.has(roleId)) ids.add(roleId);
      if (who[m.id] === false) ids.delete(roleId);
    }
    roleIds[m.id] = [...ids];
  }
  return { roles, roleIds, everyone: d.everyone ?? group.everyonePermissions ?? [] };
}

/** O que falta mandar ao servidor, na ordem em que precisa ir. */
function pendingSteps(group: Group, d: Draft): ((a: RoleActions, ids: Map<string, string>) => Promise<unknown>)[] {
  const steps: ((a: RoleActions, ids: Map<string, string>) => Promise<unknown>)[] = [];
  const view = withDraft(group, d);
  const real = (ids: Map<string, string>, id: string) => ids.get(id) ?? id;
  const live = byPosition(group.roles);
  for (const { id } of d.created) {
    const r = view.roles.find((x) => x.id === id)!;
    steps.push(async (a, ids) => {
      const { roleId } = await a.create({ name: r.name.trim(), color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions });
      ids.set(id, roleId);
    });
  }
  for (const r of live) {
    const e = d.edits[r.id];
    if (!e) continue;
    const fields: Partial<RoleFields> = {};
    if (e.name !== undefined && e.name.trim() !== r.name) fields.name = e.name.trim();
    if (e.color !== undefined && e.color !== r.color.toLowerCase()) fields.color = e.color;
    if (e.hoist !== undefined && e.hoist !== r.hoist) fields.hoist = e.hoist;
    if (e.mentionable !== undefined && e.mentionable !== r.mentionable) fields.mentionable = e.mentionable;
    if (Object.keys(fields).length > 0) steps.push((a) => a.update({ roleId: r.id, ...fields }));
    const { permissions } = e;
    if (permissions && onKeys(permissions) !== onKeys(r.permissions)) steps.push((a) => a.setPermissions({ roleId: r.id, permissions }));
  }
  if (d.everyone && !sameList([...d.everyone].sort(), [...(group.everyonePermissions ?? [])].sort())) {
    steps.push((a) => a.setEveryone({ permissions: view.everyone }));
  }
  for (const [roleId, who] of Object.entries(d.members)) {
    if (!view.roles.some((r) => r.id === roleId)) continue;
    for (const m of group.members) {
      const assign = who[m.id];
      if (assign !== undefined && assign !== m.roleIds.includes(roleId)) steps.push((a, ids) => a.assign({ roleId: real(ids, roleId), memberId: m.id, assign }));
    }
  }
  const order = view.roles.map((r) => r.id);
  if (!sameList(order, [...live, ...d.created].map((r) => r.id))) {
    steps.push((a, ids) => a.reorder({ roleIds: order.map((id) => real(ids, id)) }));
  }
  return steps;
}

/** Depois de um erro no meio: os cargos já criados deixam de ser rascunho. */
function settle(d: Draft, ids: Map<string, string>): Draft {
  const real = (id: string) => ids.get(id) ?? id;
  const remap = <T,>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).map(([id, v]) => [real(id), v]));
  return { ...d, created: d.created.filter((r) => !ids.has(r.id)), edits: remap(d.edits), members: remap(d.members), order: d.order?.map(real) ?? null };
}

function Toggle({ checked, onChange, label, disabled, title }: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; title?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`shrink-0 w-11 h-6 rounded-full relative transition-colors disabled:opacity-40 ${checked ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]"}`}
    >
      <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : ""}`} />
    </button>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-4 py-2 cursor-pointer">
      <span>
        <span className="block text-sm font-medium">{title}</span>
        {hint && <span className="block text-xs text-[var(--dim)]">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function PermissionList({ has, onToggle, disabledFor, hideAdmin, prefix = "" }: {
  has: (key: string) => boolean;
  onToggle: (key: string, on: boolean) => void;
  disabledFor: (key: string) => string | boolean;
  hideAdmin?: boolean;
  prefix?: string;
}) {
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const groups = PERMISSION_GROUPS.map((g) => ({
    ...g,
    keys: g.keys.filter((k) => !(hideAdmin && k === "administrator") && (!q || (ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k).toLowerCase().includes(q))),
  })).filter((g) => g.keys.length > 0);
  return (
    <div className="space-y-4">
      <input value={search} onChange={(e) => setSearch(e.target.value)} type="text" placeholder="Buscar permissões" aria-label="Buscar permissões" className={inputCls} />
      {groups.map((g) => (
        <section key={g.title}>
          <h5 className="text-sm font-semibold text-[var(--heading)]">{g.title}</h5>
          {g.note && <p className="text-xs text-[var(--dim)] mt-0.5">{g.note}</p>}
          {g.keys.map((k) => {
            const why = disabledFor(k);
            const label = ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k;
            return (
              <Row key={k} title={label}>
                <Toggle checked={has(k)} onChange={(on) => onToggle(k, on)} label={prefix + label} disabled={Boolean(why)} title={typeof why === "string" ? why : undefined} />
              </Row>
            );
          })}
        </section>
      ))}
      {groups.length === 0 && <p className="text-sm text-[var(--dim)]">Nenhuma permissão com esse nome.</p>}
    </div>
  );
}

export function RoleManager({ group, canManage, actions, onPreview, onViewAsRoles, leaveGuard }: {
  group: Group;
  canManage: boolean;
  actions: RoleActions;
  onPreview: (preview: RolePreview | null) => void;
  onViewAsRoles: (roleIds: string[]) => void;
  /** Quem fecha a janela ou troca de aba pergunta aqui antes. */
  leaveGuard: RefObject<(() => boolean) | null>;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"display" | "permissions" | "members">("display");
  const [search, setSearch] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [alerts, setAlerts] = useState(0);
  const [nameError, setNameError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewAs, setViewAs] = useState<string[] | null>(null);
  // Ref e não state: os eventos de arrastar chegam em rajada, sem desenhar
  // a tela entre um e outro.
  const dragRef = useRef<string | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const nextId = useRef(0);

  const view = useMemo(() => withDraft(group, draft), [group, draft]);
  const steps = useMemo(() => pendingSteps(group, draft), [group, draft]);
  const dirty = steps.length > 0;

  // A prévia redesenha o app inteiro: vai em segundo plano para o seletor de
  // cor não engasgar.
  const preview = useDeferredValue(dirty ? view : null);
  useEffect(() => {
    onPreview(preview && { groupId: group.id, roles: preview.roles, roleIds: preview.roleIds });
  }, [preview, group.id, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  const canLeave = () => {
    if (!dirty) return true;
    setAlerts((n) => n + 1);
    return false;
  };
  useEffect(() => {
    leaveGuard.current = canLeave;
    return () => { leaveGuard.current = null; };
  });

  // Hierarquia: meu cargo mais alto. Cargos na altura dele ou acima ficam
  // travados; o servidor reforça. Sem linha de membro (admin do app) não há
  // trava, e cargo sem permissão nenhuma (o VIP) não conta.
  const me = group.members.find((m) => m.isSelf);
  const mine = group.roles.filter((r) => me?.roleIds.includes(r.id));
  const ranks = mine.filter((r) => r.name === "Admin" || Object.keys(r.permissions).length > 0).map((r) => r.position);
  const highest = ranks.length > 0 ? Math.min(...ranks) : null;
  const iAmAdmin = group.isAdmin === true || (me === undefined && highest === null) || mine.some((r) => r.permissions["administrator"] === true);
  const isNew = (id: string) => draft.created.some((r) => r.id === id);
  const locked = (r: Role) => !iAmAdmin && highest !== null && !isNew(r.id) && r.position <= highest;

  const { roles } = view;
  const count = (roleId: string) => group.members.filter((m) => view.roleIds[m.id]?.includes(roleId)).length;
  const everyone = selectedId === EVERYONE;
  const role = everyone ? undefined : (roles.find((r) => r.id === selectedId) ?? roles.find((r) => r.name !== "Admin" && !locked(r)) ?? roles[0]);
  const isAdminRole = role?.name === "Admin" && !isNew(role.id);
  const readOnly = saving || !canManage || (role !== undefined && locked(role));

  const select = (id: string) => {
    setSelectedId(id);
    setConfirmDelete(false);
    setNameError(false);
  };
  const edit = (roleId: string, patch: RoleEdit) => setDraft((d) => ({ ...d, edits: { ...d.edits, [roleId]: { ...d.edits[roleId], ...patch } } }));
  const create = () => {
    const id = `novo-${++nextId.current}`;
    setDraft((d) => ({
      ...d,
      created: [...d.created, { id, name: "novo cargo", color: DEFAULT_COLOR, hoist: false, mentionable: false, permissions: {}, position: Number.MAX_SAFE_INTEGER } as Role],
      order: d.order && [...d.order, id],
    }));
    setSearch("");
    setTab("display");
    select(id);
  };
  const remove = async (id: string) => {
    if (!isNew(id)) {
      setSaving(true);
      const ok = await actions.remove({ roleId: id }).then(() => true, () => false);
      setSaving(false);
      if (!ok) return;
    }
    setDraft((d) => {
      const { [id]: _e, ...edits } = d.edits;
      const { [id]: _m, ...members } = d.members;
      return { ...d, edits, members, created: d.created.filter((r) => r.id !== id), order: d.order?.filter((x) => x !== id) ?? null };
    });
    setSelectedId(null);
    setConfirmDelete(false);
  };
  const lockedTop = roles.filter(locked).length;
  const move = (id: string, to: number) => {
    const ids = roles.map((r) => r.id);
    const from = ids.indexOf(id);
    if (from < lockedTop) return;
    ids.splice(from, 1);
    ids.splice(Math.max(lockedTop, Math.min(ids.length, to > from ? to - 1 : to)), 0, id);
    setDraft((d) => ({ ...d, order: ids }));
  };
  const endDrag = () => {
    dragRef.current = null;
    setDrop(null);
  };

  const save = async () => {
    const unnamed = roles.find((r) => !r.name.trim());
    if (unnamed) {
      select(unnamed.id);
      setTab("display");
      setNameError(true);
      return;
    }
    setSaving(true);
    const ids = new Map<string, string>();
    try {
      // Um de cada vez: cada resposta traz o estado inteiro, e fora de ordem
      // uma antiga desfaria a nova na tela.
      for (const step of steps) await step(actions, ids);
      setDraft(EMPTY);
    } catch {
      setDraft((d) => settle(d, ids)); // o aviso do erro já apareceu
    }
    setSelectedId((id) => (id && ids.get(id)) ?? id);
    setAlerts(0);
    setSaving(false);
  };
  const reset = () => {
    setDraft(EMPTY);
    setAlerts(0);
    setNameError(false);
  };

  const shown = roles.map((r, i) => ({ r, i })).filter(({ r }) => r.name.toLowerCase().includes(search.trim().toLowerCase()));
  const itemCls = (active: boolean) => `w-full min-h-9 px-2.5 py-1.5 rounded-md flex items-center gap-2 text-left text-sm font-medium ${active ? "bg-[var(--selected)] text-[var(--heading)]" : "text-[var(--dim)] hover:bg-[var(--hover)] hover:text-[var(--text)]"}`;
  const sample = me ?? group.members[0];
  const people = group.members.filter((m) => m.name.toLowerCase().includes(memberSearch.trim().toLowerCase()));

  return (
    <div className="min-h-[72vh] flex flex-col">
      {!canManage && <p className="text-sm text-[var(--dim)] mb-3">Você pode ver os cargos. Só quem gerencia cargos pode mudar.</p>}
      <div className="flex gap-5 items-start">
        <div className="w-48 shrink-0 sticky top-0 space-y-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} type="text" placeholder="Buscar cargos" aria-label="Buscar cargos" className={inputCls} />
          {canManage && (
            <button type="button" onClick={create} disabled={saving} className={btnPrimary + " w-full flex items-center justify-center gap-1.5"}>
              <IconPlus className="w-4 h-4" /> Criar cargo
            </button>
          )}
          <ul
            className="space-y-0.5 max-h-[42vh] overflow-y-auto custom-scroll"
            aria-label="Cargos, do mais alto para o mais baixo"
            onDragOver={(e) => { if (dragRef.current) e.preventDefault(); }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragRef.current && drop !== null) move(dragRef.current, drop);
              endDrag();
            }}
          >
            {shown.map(({ r, i }) => {
              // Com a busca ligada as posições da lista não são as reais.
              const draggable = canManage && !saving && !locked(r) && !search.trim();
              return (
                <li
                  key={r.id}
                  draggable={draggable}
                  onDragStart={(e) => {
                    dragRef.current = r.id;
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={endDrag}
                  onDragOver={(e) => {
                    if (!dragRef.current) return;
                    const box = e.currentTarget.getBoundingClientRect();
                    setDrop(e.clientY < box.top + box.height / 2 ? i : i + 1);
                  }}
                  className={`relative ${drop === i ? "before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:bg-[var(--accent)]" : drop === roles.length && i === roles.length - 1 ? "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-[var(--accent)]" : ""}`}
                >
                  <button
                    type="button"
                    aria-current={role?.id === r.id ? "true" : undefined}
                    onClick={() => select(r.id)}
                    onKeyDown={(e) => {
                      if (!draggable || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                      e.preventDefault();
                      move(r.id, e.key === "ArrowUp" ? i - 1 : i + 2);
                    }}
                    title={locked(r) ? "Acima do seu cargo" : draggable ? "Arraste ou use Alt com as setas para mudar a ordem" : undefined}
                    className={itemCls(role?.id === r.id)}
                  >
                    <span style={{ color: r.color }}><IconShield className="w-4 h-4" /></span>
                    <span className="flex-1 truncate">{r.name || "sem nome"}</span>
                    {locked(r) ? <IconLock className="w-3.5 h-3.5" /> : <span className="text-xs tabular-nums text-[var(--muted)]" title={`${count(r.id)} ${count(r.id) === 1 ? "membro" : "membros"}`}>{count(r.id)}</span>}
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-2.5 py-2 text-sm text-[var(--dim)]">Nenhum cargo com esse nome.</li>}
          </ul>
          <div className="pt-2 border-t border-[var(--border)] space-y-0.5">
            <button type="button" aria-current={everyone ? "true" : undefined} onClick={() => select(EVERYONE)} className={itemCls(everyone)}>
              <IconShield className="w-4 h-4" />
              <span className="flex-1 truncate">Todos (@everyone)</span>
            </button>
            {canManage && (
              <button type="button" aria-expanded={viewAs !== null} onClick={() => setViewAs(viewAs ? null : role ? [role.id] : [])} className={itemCls(viewAs !== null)}>
                <IconEye className="w-4 h-4" />
                <span className="flex-1">Ver como um cargo</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 min-w-0 space-y-4 pb-4">
          {viewAs && (
            <div className="p-3 rounded-lg bg-[var(--surface-2)] space-y-2">
              <p className="text-sm">Escolha os cargos e veja o servidor como quem só tem eles. Nada muda para os outros.</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {roles.filter((r) => !isNew(r.id)).map((r) => (
                  <label key={r.id} className="flex items-center gap-1.5 text-sm cursor-pointer">
                    <input type="checkbox" className="accent-[var(--accent)]" checked={viewAs.includes(r.id)} onChange={(e) => setViewAs(e.target.checked ? [...viewAs, r.id] : viewAs.filter((x) => x !== r.id))} />
                    <span style={{ color: nameInk(r.color) }}>{r.name}</span>
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => { if (canLeave()) onViewAsRoles(viewAs.filter((id) => !isNew(id))); }} className={btnPrimary}>Ver o servidor</button>
                <button type="button" onClick={() => setViewAs(null)} className={btnGhost}>Cancelar</button>
              </div>
            </div>
          )}

          {everyone && (
            <>
              <div>
                <h4 className="text-lg font-bold text-[var(--heading)]">Todos do servidor</h4>
                <p className="text-sm text-[var(--dim)]">O que qualquer membro pode fazer, mesmo sem cargo. Se desligar "Ver canal", só quem tem um cargo que permita vê os canais.</p>
              </div>
              <PermissionList
                hideAdmin
                prefix="@everyone: "
                has={(k) => view.everyone.includes(k)}
                onToggle={(k, on) => setDraft((d) => ({ ...d, everyone: on ? [...view.everyone, k] : view.everyone.filter((x) => x !== k) }))}
                disabledFor={() => readOnly}
              />
            </>
          )}

          {role && (
            <>
              <div className="flex items-center gap-2">
                <h4 className="flex-1 min-w-0 truncate text-lg font-bold" style={{ color: nameInk(role.color) }}>{role.name || "sem nome"}</h4>
                {canManage && !isAdminRole && !locked(role) && (confirmDelete ? (
                  <>
                    <button type="button" disabled={saving} onClick={() => void remove(role.id)} className="px-3 rounded-md text-sm font-medium bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]">Excluir cargo</button>
                    <button type="button" onClick={() => setConfirmDelete(false)} className={btnGhost}>Cancelar</button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmDelete(true)} aria-label={`Excluir o cargo ${role.name}`} title="Excluir cargo" className="w-9 rounded-md grid place-items-center text-[var(--dim)] hover:text-[var(--danger-soft)] hover:bg-[var(--hover)]">
                    <IconTrash className="w-5 h-5" />
                  </button>
                ))}
              </div>
              {locked(role) && <p className="text-sm text-[var(--dim)]">Este cargo está na altura do seu ou acima. Você pode ver, mas não mudar.</p>}
              <div className="flex gap-5 border-b border-[var(--border)]" role="tablist">
                {([["display", "Exibição"], ["permissions", "Permissões"], ["members", `Membros (${count(role.id)})`]] as const).map(([id, label]) => (
                  <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`text-sm font-medium border-b-2 -mb-px ${tab === id ? "border-[var(--accent)] text-[var(--heading)]" : "border-transparent text-[var(--dim)] hover:text-[var(--text)]"}`}>{label}</button>
                ))}
              </div>

              {tab === "display" && (
                <div className="space-y-5">
                  <div>
                    <label htmlFor="role-name" className="block text-sm font-medium mb-1.5">Nome do cargo</label>
                    <input
                      id="role-name"
                      value={role.name}
                      onChange={(e) => { edit(role.id, { name: e.target.value }); setNameError(false); }}
                      type="text"
                      maxLength={30}
                      disabled={readOnly || isAdminRole}
                      aria-invalid={nameError}
                      className={inputCls + " disabled:opacity-50"}
                    />
                    {nameError && <p role="alert" className="text-sm text-[var(--danger-soft)] mt-1">Dê um nome ao cargo antes de salvar.</p>}
                    {isAdminRole && <p className="text-xs text-[var(--dim)] mt-1">O Admin tem todas as permissões e não pode ser renomeado nem excluído.</p>}
                  </div>
                  <div>
                    <p className="text-sm font-medium mb-1.5">Cor do cargo</p>
                    <div className="grid grid-cols-11 gap-1.5 mb-3">
                      {SWATCHES.map((c) => (
                        <button
                          key={c}
                          type="button"
                          disabled={readOnly}
                          onClick={() => edit(role.id, { color: c })}
                          aria-label={c === DEFAULT_COLOR ? "Cor padrão" : `Cor ${c}`}
                          aria-pressed={role.color.toLowerCase() === c}
                          className={`h-9 rounded-md disabled:opacity-50 ${role.color.toLowerCase() === c ? "outline-2 outline-offset-2 outline-[var(--heading)]" : ""}`}
                          style={{ background: c }}
                        />
                      ))}
                    </div>
                    <ColorField value={role.color.toLowerCase()} onChange={(color) => edit(role.id, { color })} label="Cor personalizada do cargo" disabled={readOnly} />
                  </div>
                  {sample && (
                    <div>
                      <p className="text-sm font-medium mb-1.5">Como fica no chat</p>
                      <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3 flex gap-3">
                        <AvatarBadge avatarUrl={sample.avatarUrl} userId={sample.userId} round />
                        <div className="min-w-0">
                          <p className="font-medium truncate" style={{ color: nameInk(role.color) }}>{baseMemberName(sample.name)}</p>
                          <p>bora jogar hoje?</p>
                        </div>
                      </div>
                    </div>
                  )}
                  <div className="divide-y divide-[var(--border)]">
                    <Row title="Mostrar separado na lista de membros" hint="Quem está online com este cargo ganha uma seção própria.">
                      <Toggle checked={role.hoist} onChange={(hoist) => edit(role.id, { hoist })} label="Mostrar separado na lista de membros" disabled={readOnly} />
                    </Row>
                    <Row title="Qualquer um pode mencionar" hint="Desligado, só quem tem permissão de mencionar cargos.">
                      <Toggle checked={role.mentionable} onChange={(mentionable) => edit(role.id, { mentionable })} label="Qualquer um pode mencionar" disabled={readOnly} />
                    </Row>
                  </div>
                </div>
              )}

              {tab === "permissions" && (
                <PermissionList
                  has={(k) => isAdminRole || role.permissions[k] === true}
                  onToggle={(k, on) => edit(role.id, { permissions: { ...role.permissions, [k]: on } })}
                  disabledFor={(k) => readOnly || isAdminRole || (k === "administrator" && !iAmAdmin && "Só um administrador pode dar esta permissão.")}
                />
              )}

              {tab === "members" && (
                <div className="space-y-2">
                  <input value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} type="text" placeholder="Buscar membros" aria-label="Buscar membros" className={inputCls} />
                  {people.map((m) => (
                    <label key={m.id} className="flex items-center gap-3 px-2 py-1.5 rounded-md hover:bg-[var(--hover)] text-sm cursor-pointer">
                      <AvatarBadge avatarUrl={m.avatarUrl} userId={m.userId} round />
                      <span className="flex-1 truncate">{baseMemberName(m.name)}{m.isSelf ? " (você)" : ""}</span>
                      <Toggle
                        checked={view.roleIds[m.id]?.includes(role.id) ?? false}
                        onChange={(on) => setDraft((d) => ({ ...d, members: { ...d.members, [role.id]: { ...d.members[role.id], [m.id]: on } } }))}
                        label={`${m.name} tem o cargo ${role.name}`}
                        disabled={readOnly}
                      />
                    </label>
                  ))}
                  {people.length === 0 && <p className="text-sm text-[var(--dim)]">Nenhum membro com esse nome.</p>}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {dirty && (
        <div
          key={alerts}
          role={alerts > 0 ? "alert" : "status"}
          className={`mt-auto sticky bottom-0 z-10 rounded-lg px-4 py-2.5 flex flex-wrap items-center gap-3 shadow-[0_2px_6px_rgb(0_0_0/.3),0_10px_30px_rgb(0_0_0/.35)] ${alerts > 0 ? "unsaved-shake bg-[var(--danger-hover)] text-white" : "bg-[var(--float)] text-[var(--text)]"}`}
        >
          <p className="flex-1 min-w-[220px] text-sm font-medium">Cuidado — você tem alterações não salvas!</p>
          <button type="button" onClick={reset} disabled={saving} className="px-3 text-sm font-medium rounded-md hover:underline disabled:opacity-50">Redefinir</button>
          <button type="button" onClick={() => void save()} disabled={saving} className="px-4 text-sm font-semibold rounded-md bg-[#23A55A] text-white hover:bg-[#1f924f] disabled:opacity-60">{saving ? "Salvando..." : "Salvar Alterações"}</button>
        </div>
      )}
    </div>
  );
}
