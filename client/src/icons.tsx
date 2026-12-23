// Ícones da interface em SVG. Desenho próprio, preenchido e na mesma grade
// de 24 px, para alinhar com o texto em qualquer sistema (os emojis mudam de
// tamanho e de desenho entre Windows, navegador e celular).
import type { ReactNode } from "react";

type IconProps = { className?: string };

function Svg({ className = "w-5 h-5", children }: IconProps & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={`shrink-0 ${className}`}>
      {children}
    </svg>
  );
}

function Line({ className = "w-5 h-5", children }: IconProps & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      {children}
    </svg>
  );
}

// Risco diagonal dos ícones "desligado": um corte na cor de fundo abre
// espaço para o traço não encostar no desenho.
function Slash() {
  return (
    <>
      <path d="M4.6 2.2 22 19.6" stroke="var(--icon-cut, var(--panel))" strokeWidth={2.4} strokeLinecap="round" />
      <path d="M2.8 3.4 20.6 21.2" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" />
    </>
  );
}

const MIC = (
  <>
    <path d="M12 2a4 4 0 0 0-4 4v5a4 4 0 0 0 8 0V6a4 4 0 0 0-4-4Z" />
    <path d="M6 10a1 1 0 1 0-2 0v1a8 8 0 0 0 7 7.94V20H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-1.06A8 8 0 0 0 20 11v-1a1 1 0 1 0-2 0v1a6 6 0 0 1-12 0v-1Z" />
  </>
);
export const IconMic = (p: IconProps) => <Svg {...p}>{MIC}</Svg>;
export const IconMicOff = (p: IconProps) => <Svg {...p}>{MIC}<Slash /></Svg>;

const HEADPHONES = (
  <path d="M12 3a9 9 0 0 0-9 9v5.5A3.5 3.5 0 0 0 6.5 21H7a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2H5v-1a7 7 0 0 1 14 0v1h-2a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h.5a3.5 3.5 0 0 0 3.5-3.5V12a9 9 0 0 0-9-9Z" />
);
export const IconHeadphones = (p: IconProps) => <Svg {...p}>{HEADPHONES}</Svg>;
export const IconHeadphonesOff = (p: IconProps) => <Svg {...p}>{HEADPHONES}<Slash /></Svg>;

const VIDEO = <path d="M4 5a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-1.6l4.3 2.9A1.1 1.1 0 0 0 22 16.4V7.6a1.1 1.1 0 0 0-1.7-.9L16 9.6V8a3 3 0 0 0-3-3H4Z" />;
export const IconVideo = (p: IconProps) => <Svg {...p}>{VIDEO}</Svg>;
export const IconVideoOff = (p: IconProps) => <Svg {...p}>{VIDEO}<Slash /></Svg>;

export const IconScreen = (p: IconProps) => (
  <Svg {...p}>
    <path fillRule="evenodd" d="M5 3a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h6v2H8a1 1 0 1 0 0 2h8a1 1 0 1 0 0-2h-3v-2h6a3 3 0 0 0 3-3V6a3 3 0 0 0-3-3H5Zm7.7 2.8a1 1 0 0 0-1.4 0l-3 3a1 1 0 0 0 1.4 1.4L11 8.9V13a1 1 0 1 0 2 0V8.9l1.3 1.3a1 1 0 0 0 1.4-1.4l-3-3Z" />
  </Svg>
);
export const IconScreenStop = (p: IconProps) => (
  <Svg {...p}>
    <path fillRule="evenodd" d="M5 3a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h6v2H8a1 1 0 1 0 0 2h8a1 1 0 1 0 0-2h-3v-2h6a3 3 0 0 0 3-3V6a3 3 0 0 0-3-3H5Zm4.7 3.3a1 1 0 0 0-1.4 1.4l2.3 2.3-2.3 2.3a1 1 0 1 0 1.4 1.4l2.3-2.3 2.3 2.3a1 1 0 0 0 1.4-1.4L13.4 10l2.3-2.3a1 1 0 0 0-1.4-1.4L12 8.6 9.7 6.3Z" />
  </Svg>
);
export const IconHangup = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 8c-3.6 0-6.9 1.1-9.3 3-.9.7-1.1 1.9-.7 2.9l.9 2.2c.4 1 1.4 1.5 2.4 1.2l3-.8c.9-.2 1.5-1 1.6-1.9l.1-1.4c1.3-.3 2.7-.3 4 0l.1 1.4c.1.9.7 1.7 1.6 1.9l3 .8c1 .3 2-.2 2.4-1.2l.9-2.2c.4-1 .2-2.2-.7-2.9C18.9 9.1 15.6 8 12 8Z" />
  </Svg>
);
export const IconNoise = (p: IconProps) => (
  <Line {...p}>
    <path d="M3 10v4M7 6v12M11 9v6M15 4v16M19 8v8" />
  </Line>
);
export const IconNoiseOff = (p: IconProps) => (
  <Line {...p}>
    <path d="M3 11v2M7 11v2M11 11v2M15 11v2M19 11v2" />
  </Line>
);
export const IconActivity = (p: IconProps) => (
  <Svg {...p}>
    <path fillRule="evenodd" d="M7 6a5.5 5.5 0 0 0-5.3 4.1l-1 4A4 4 0 0 0 7.6 17.8L9.2 16h5.6l1.6 1.8a4 4 0 0 0 6.9-3.7l-1-4A5.5 5.5 0 0 0 17 6H7Zm.5 2.5a1 1 0 0 1 1 1V10H9a1 1 0 1 1 0 2h-.5v.5a1 1 0 1 1-2 0V12H6a1 1 0 1 1 0-2h.5v-.5a1 1 0 0 1 1-1Zm8.5 0a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Zm2 3a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Z" />
  </Svg>
);

export const IconSpeaker = (p: IconProps) => (
  <Svg {...p}>
    <path d="M11.4 3.2A1 1 0 0 1 13 4v16a1 1 0 0 1-1.6.8L6.5 17H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2.5l4.9-3.8Z" />
    <path d="M16 8.5a5 5 0 0 1 0 7M18.7 5.5a9 9 0 0 1 0 13" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
  </Svg>
);
export const IconSpeakerOff = (p: IconProps) => (
  <Svg {...p}>
    <path d="M11.4 3.2A1 1 0 0 1 13 4v16a1 1 0 0 1-1.6.8L6.5 17H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2.5l4.9-3.8Z" />
    <path d="m16.5 9.5 5 5m0-5-5 5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
  </Svg>
);
export const IconStage = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="10" r="3" />
    <path d="M7 20a5 5 0 0 1 10 0 1 1 0 0 1-1 1H8a1 1 0 0 1-1-1Z" />
    <path d="M6.3 14.5a7 7 0 1 1 11.4 0M3.6 17a10.5 10.5 0 1 1 16.8 0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
  </Svg>
);
export const IconHash = (p: IconProps) => (
  <Line {...p}>
    <path d="M9.5 4 7.5 20M16.5 4l-2 16M4.5 9h16M3.5 15h16" />
  </Line>
);
export const IconLock = (p: IconProps) => (
  <Svg {...p}>
    <path fillRule="evenodd" d="M7 9V7a5 5 0 0 1 10 0v2h.5A2.5 2.5 0 0 1 20 11.5v7a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-7A2.5 2.5 0 0 1 6.5 9H7Zm2 0h6V7a3 3 0 0 0-6 0v2Z" />
  </Svg>
);

export const IconFriends = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="9" cy="8" r="4" />
    <path d="M1.5 19a7.5 7.5 0 0 1 15 0 1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1Z" />
    <path d="M15.2 11.7A4 4 0 0 0 15.2 4.3 6 6 0 0 1 15.2 11.7ZM18.5 20h3a1 1 0 0 0 1-1c0-3.2-2.2-5.9-5.2-6.7A9.4 9.4 0 0 1 18.5 19v1Z" />
  </Svg>
);
export const IconUserPlus = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="10" cy="8" r="4" />
    <path d="M2.5 19a7.5 7.5 0 0 1 15 0 1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1ZM19 5a1 1 0 0 1 1 1v2h2a1 1 0 1 1 0 2h-2v2a1 1 0 1 1-2 0v-2h-2a1 1 0 1 1 0-2h2V6a1 1 0 0 1 1-1Z" />
  </Svg>
);
export const IconCompass = (p: IconProps) => (
  <Svg {...p}>
    <path fillRule="evenodd" d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm4.7-14.7-2.6 6.3a1 1 0 0 1-.5.5l-6.3 2.6 2.6-6.3a1 1 0 0 1 .5-.5l6.3-2.6ZM12 13.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Z" />
  </Svg>
);
export const IconDownload = (p: IconProps) => (
  <Line {...p}>
    <path d="M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </Line>
);
export const IconGear = (p: IconProps) => (
  <Svg {...p}>
    <path fillRule="evenodd" d="M10.5 1.8a1 1 0 0 0-1 .8l-.4 2.1c-.4.2-.8.4-1.2.7l-2-.7a1 1 0 0 0-1.2.4L3.2 7.7A1 1 0 0 0 3.4 9L5 10.4a7 7 0 0 0 0 1.4v1.3l-1.6 1.4a1 1 0 0 0-.2 1.3l1.5 2.6a1 1 0 0 0 1.2.4l2-.7c.4.3.8.5 1.2.7l.4 2.1a1 1 0 0 0 1 .8h3a1 1 0 0 0 1-.8l.4-2.1c.4-.2.8-.4 1.2-.7l2 .7a1 1 0 0 0 1.2-.4l1.5-2.6a1 1 0 0 0-.2-1.3L19 13.1v-2.7L20.6 9a1 1 0 0 0 .2-1.3l-1.5-2.6a1 1 0 0 0-1.2-.4l-2 .7c-.4-.3-.8-.5-1.2-.7l-.4-2.1a1 1 0 0 0-1-.8h-3ZM12 15.3a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" />
  </Svg>
);
export const IconPlus = (p: IconProps) => <Line {...p}><path d="M12 4v16M4 12h16" /></Line>;
export const IconPlusCircle = (p: IconProps) => (
  <Svg {...p}>
    <path fillRule="evenodd" d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-15a1 1 0 0 1 1 1v3h3a1 1 0 1 1 0 2h-3v3a1 1 0 1 1-2 0v-3H8a1 1 0 1 1 0-2h3V8a1 1 0 0 1 1-1Z" />
  </Svg>
);
export const IconInbox = (p: IconProps) => (
  <Svg {...p}>
    <path fillRule="evenodd" d="M5 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V6a3 3 0 0 0-3-3H5ZM4 14V6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v8h-3.2a1 1 0 0 0-1 .8 3.9 3.9 0 0 1-7.6 0 1 1 0 0 0-1-.8H4Z" />
  </Svg>
);
export const IconHelp = (p: IconProps) => (
  <Svg {...p}>
    <path fillRule="evenodd" d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm-.3-15.2c-1.1 0-1.9.6-2.2 1.5a1 1 0 1 1-1.9-.6c.6-1.8 2.2-2.9 4.1-2.9 2.4 0 4.3 1.6 4.3 3.8 0 1.7-1 2.7-2 3.4-.8.6-1 .9-1 1.5a1 1 0 1 1-2 0c0-1.7 1-2.5 1.9-3.2.7-.5 1.1-.9 1.1-1.7 0-1-.8-1.8-2.3-1.8ZM12 18.3a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6Z" />
  </Svg>
);
export const IconChevronDown = (p: IconProps) => <Line {...p}><path d="m6 9 6 6 6-6" /></Line>;
export const IconChevronRight = (p: IconProps) => <Line {...p}><path d="m9 6 6 6-6 6" /></Line>;
export const IconClose = (p: IconProps) => <Line {...p}><path d="m5 5 14 14M19 5 5 19" /></Line>;
export const IconCheck = (p: IconProps) => <Line {...p}><path d="m4 12.5 5 5L20 6.5" /></Line>;
export const IconBolt = (p: IconProps) => (
  <Svg {...p}><path d="M13.6 1.6a1 1 0 0 1 .7 1.2L12.7 9H19a1 1 0 0 1 .8 1.6l-9 11.5a1 1 0 0 1-1.75-.9L10.7 14H5a1 1 0 0 1-.8-1.6l8.2-10.5a1 1 0 0 1 1.2-.3Z" /></Svg>
);
export const IconTag = (p: IconProps) => (
  <Svg {...p}><path fillRule="evenodd" d="M3 5a2 2 0 0 1 2-2h6.6a3 3 0 0 1 2.1.9l6.9 6.9a3 3 0 0 1 0 4.2l-5.6 5.6a3 3 0 0 1-4.2 0l-6.9-6.9A3 3 0 0 1 3 11.6V5Zm5 4.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z" /></Svg>
);
export const IconCode = (p: IconProps) => <Line {...p}><path d="m8 6-6 6 6 6M16 6l6 6-6 6M14 4l-4 16" /></Line>;
export const IconCalendar = (p: IconProps) => (
  <Svg {...p}><path fillRule="evenodd" d="M7 2a1 1 0 0 1 1 1v1h8V3a1 1 0 1 1 2 0v1h1a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h1V3a1 1 0 0 1 1-1ZM4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9H4Zm3 2.5h3v3H7v-3Z" /></Svg>
);
export const IconFolder = (p: IconProps) => (
  <Svg {...p}><path d="M2 6a3 3 0 0 1 3-3h3.9a3 3 0 0 1 2.1.9L12.1 5H19a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V6Z" /></Svg>
);
export const IconApps = (p: IconProps) => (
  <Svg {...p}><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /></Svg>
);
const BELL = <path d="M12 2a7 7 0 0 0-7 7v3.6l-1.7 2.9A1 1 0 0 0 4.2 17h15.6a1 1 0 0 0 .9-1.5L19 12.6V9a7 7 0 0 0-7-7ZM9 18.5a3 3 0 0 0 6 0H9Z" />;
export const IconBell = (p: IconProps) => <Svg {...p}>{BELL}</Svg>;
export const IconBellOff = (p: IconProps) => <Svg {...p}>{BELL}<Slash /></Svg>;
export const IconShield = (p: IconProps) => (
  <Svg {...p}><path d="M11.5 2.1a1 1 0 0 1 1 0L20 5.3a1 1 0 0 1 .7 1c0 7.2-2.9 12.4-8.2 15.5a1 1 0 0 1-1 0C6.2 18.7 3.3 13.5 3.3 6.3a1 1 0 0 1 .7-1l7.5-3.2Z" /></Svg>
);
export const IconPencil = (p: IconProps) => (
  <Svg {...p}><path d="M16.3 3.3a2.4 2.4 0 0 1 3.4 0l1 1a2.4 2.4 0 0 1 0 3.4L19 9.4 14.6 5l1.7-1.7ZM13.2 6.4 3.8 15.8a2 2 0 0 0-.5.9l-1 3.8a1 1 0 0 0 1.2 1.2l3.8-1a2 2 0 0 0 .9-.5l9.4-9.4-4.4-4.4Z" /></Svg>
);
const EYE = <path fillRule="evenodd" d="M12 5c-5 0-8.7 3.3-10.1 6.3a1.7 1.7 0 0 0 0 1.4C3.3 15.7 7 19 12 19s8.7-3.3 10.1-6.3a1.7 1.7 0 0 0 0-1.4C20.7 8.3 17 5 12 5Zm0 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" />;
export const IconEye = (p: IconProps) => <Svg {...p}>{EYE}</Svg>;
export const IconEyeOff = (p: IconProps) => <Svg {...p}>{EYE}<Slash /></Svg>;
export const IconCopy = (p: IconProps) => (
  <Svg {...p}><path d="M9 2a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V5a3 3 0 0 0-3-3H9Z" /><path d="M4 7.3A3 3 0 0 0 3 9.5V18a4 4 0 0 0 4 4h7.5a3 3 0 0 0 2.2-1H7a3 3 0 0 1-3-3V7.3Z" /></Svg>
);
export const IconHome = (p: IconProps) => (
  <Svg {...p}><path d="M11.3 2.6a1 1 0 0 1 1.4 0l9 8.7a1 1 0 0 1-.7 1.7H20v7a2 2 0 0 1-2 2h-3.5v-6a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1v6H6a2 2 0 0 1-2-2v-7H3a1 1 0 0 1-.7-1.7l9-8.7Z" /></Svg>
);
export const IconPin = (p: IconProps) => (
  <Svg {...p}><path d="M14.7 2.3a1 1 0 0 0-1.4 1.4l.5.5-4.6 4.6a6 6 0 0 0-5 1.5 1 1 0 0 0 0 1.4l3.7 3.7-5.3 5.3a1 1 0 1 0 1.4 1.4l5.3-5.3 3.7 3.7a1 1 0 0 0 1.4 0 6 6 0 0 0 1.5-5l4.6-4.6.5.5a1 1 0 0 0 1.4-1.4l-7.7-7.7Z" /></Svg>
);
export const IconThread = (p: IconProps) => (
  <Svg {...p}><path fillRule="evenodd" d="M5 3a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h2v3a1 1 0 0 0 1.7.7L12.4 18H19a3 3 0 0 0 3-3V6a3 3 0 0 0-3-3H5Zm2 5a1 1 0 0 1 1-1h8a1 1 0 1 1 0 2H8a1 1 0 0 1-1-1Zm1 3a1 1 0 1 0 0 2h5a1 1 0 1 0 0-2H8Z" /></Svg>
);
export const IconChat = (p: IconProps) => (
  <Svg {...p}><path d="M12 2.5c-5.5 0-10 3.9-10 8.8 0 2.5 1.2 4.7 3 6.3v2.9a1 1 0 0 0 1.5.9l3.2-1.7c.7.1 1.5.2 2.3.2 5.5 0 10-3.9 10-8.7s-4.5-8.7-10-8.7Z" /></Svg>
);
export const IconSearch = (p: IconProps) => <Line {...p}><circle cx="10.5" cy="10.5" r="6.5" /><path d="m20 20-4.8-4.8" /></Line>;
export const IconDots = (p: IconProps) => <Svg {...p}><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></Svg>;
export const IconReply = (p: IconProps) => (
  <Svg {...p}><path d="M10.7 4.3a1 1 0 0 1 0 1.4L7.4 9H13a8 8 0 0 1 8 8v2a1 1 0 1 1-2 0v-2a6 6 0 0 0-6-6H7.4l3.3 3.3a1 1 0 0 1-1.4 1.4l-5-5a1 1 0 0 1 0-1.4l5-5a1 1 0 0 1 1.4 0Z" /></Svg>
);
export const IconForward = (p: IconProps) => (
  <Svg {...p}><path d="M13.3 4.3a1 1 0 0 0 0 1.4L16.6 9H11a8 8 0 0 0-8 8v2a1 1 0 1 0 2 0v-2a6 6 0 0 1 6-6h5.6l-3.3 3.3a1 1 0 0 0 1.4 1.4l5-5a1 1 0 0 0 0-1.4l-5-5a1 1 0 0 0-1.4 0Z" /></Svg>
);
export const IconSmile = (p: IconProps) => (
  <Svg {...p}><path fillRule="evenodd" d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM8.5 11.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm8.5-1.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm-8.9 4.2a1 1 0 0 0-1.7 1A6.6 6.6 0 0 0 12 18.3a6.6 6.6 0 0 0 5.6-3.1 1 1 0 1 0-1.7-1A4.6 4.6 0 0 1 12 16.3a4.6 4.6 0 0 1-3.9-2.1Z" /></Svg>
);
export const IconGift = (p: IconProps) => (
  <Svg {...p}><path fillRule="evenodd" d="M7.5 2A3.5 3.5 0 0 0 4.3 7H4a2 2 0 0 0-2 2v1a1 1 0 0 0 1 1h8V7h2v4h8a1 1 0 0 0 1-1V9a2 2 0 0 0-2-2h-.3A3.5 3.5 0 0 0 16.5 2C14.5 2 13 3.3 12 5c-1-1.7-2.5-3-4.5-3Zm0 2C8.8 4 9.9 5.2 10.7 7H7.5a1.5 1.5 0 0 1 0-3Zm9 0a1.5 1.5 0 0 1 0 3h-3.2c.8-1.8 1.9-3 3.2-3Z" /><path d="M3.5 13H11v9H6.5a3 3 0 0 1-3-3v-6ZM13 22h4.5a3 3 0 0 0 3-3v-6H13v9Z" /></Svg>
);
export const IconGif = (p: IconProps) => (
  <Svg {...p}><path fillRule="evenodd" d="M5 4a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3H5Zm3.3 4.5c1.1 0 2 .4 2.6 1.1l-1.1 1c-.4-.4-.9-.6-1.4-.6-1.1 0-1.8.8-1.8 2s.7 2 1.8 2c.4 0 .7-.1 1-.2v-1H8.1v-1.3h2.8v3.1c-.6.6-1.5.9-2.5.9-2.1 0-3.4-1.4-3.4-3.5s1.3-3.5 3.3-3.5Zm4 .1h1.6v6.8h-1.6V8.6Zm3 0h4.2V10h-2.6v1.4h2.3v1.4h-2.3v2.6h-1.6V8.6Z" /></Svg>
);
export const IconSticker = (p: IconProps) => (
  <Svg {...p}><path fillRule="evenodd" d="M5 2a3 3 0 0 0-3 3v14a3 3 0 0 0 3 3h8.5v-4.5a4 4 0 0 1 4-4H22V5a3 3 0 0 0-3-3H5Zm3.5 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm8.5-1.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm-8.9 4.2a1 1 0 1 0-1.7 1 6.6 6.6 0 0 0 4.6 3 1 1 0 0 0 .3-2 4.6 4.6 0 0 1-3.2-2Z" /><path d="M15.5 21.5V17.5a2 2 0 0 1 2-2h4l-6 6Z" /></Svg>
);
export const IconTrash = (p: IconProps) => (
  <Svg {...p}><path d="M9.5 2a2 2 0 0 0-1.8 1.2L7.3 4H4a1 1 0 0 0 0 2h16a1 1 0 1 0 0-2h-3.3l-.4-.8A2 2 0 0 0 14.5 2h-5ZM5 8h14l-.9 11.2A3 3 0 0 1 15.1 22H8.9a3 3 0 0 1-3-2.8L5 8Z" /></Svg>
);
export const IconSend = (p: IconProps) => (
  <Svg {...p}><path d="M3.2 3.2a1 1 0 0 1 1.1-.2l17 8a1 1 0 0 1 0 1.9l-17 8a1 1 0 0 1-1.4-1.2L5 13h7a1 1 0 1 0 0-2H5L2.9 4.3a1 1 0 0 1 .3-1.1Z" /></Svg>
);
export const IconExpand = (p: IconProps) => <Line {...p}><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" /></Line>;
export const IconPopout = (p: IconProps) => <Line {...p}><path d="M14 4h6v6M20 4l-9 9M10 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4" /></Line>;
export const IconGrid = (p: IconProps) => <Svg {...p}><rect x="2.5" y="4" width="8.5" height="7" rx="1.5" /><rect x="13" y="4" width="8.5" height="7" rx="1.5" /><rect x="2.5" y="13" width="8.5" height="7" rx="1.5" /><rect x="13" y="13" width="8.5" height="7" rx="1.5" /></Svg>;
export const IconFocus = (p: IconProps) => <Svg {...p}><rect x="2.5" y="3" width="19" height="12" rx="2" /><rect x="2.5" y="17" width="5" height="4" rx="1" /><rect x="9.5" y="17" width="5" height="4" rx="1" /><rect x="16.5" y="17" width="5" height="4" rx="1" /></Svg>;
export const IconSwap = (p: IconProps) => <Line {...p}><path d="M4 8h14m0 0-3.5-3.5M18 8l-3.5 3.5M20 16H6m0 0 3.5-3.5M6 16l3.5 3.5" /></Line>;
