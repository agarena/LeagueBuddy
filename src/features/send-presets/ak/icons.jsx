const S = ({ size = 16, children, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
    {children}
  </svg>
)

export const IconPlus = ({ size = 16 }) => <S size={size}><path d="M12 5v14M5 12h14" /></S>
export const IconEdit = ({ size = 16 }) => <S size={size}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></S>
export const IconExpand = ({ size = 16 }) => <S size={size}><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></S>
export const IconTrash = ({ size = 16 }) => <S size={size}><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" /></S>
export const IconCopy = ({ size = 16 }) => <S size={size}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></S>
export const IconUndo = ({ size = 16 }) => <S size={size}><path d="M3 10h11a5 5 0 0 1 0 10H8" /><path d="M7 6l-4 4 4 4" /></S>
export const IconSave = ({ size = 16 }) => <S size={size}><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" /><path d="M17 21v-8H7v8M7 3v5h8" /></S>
export const IconSend = ({ size = 15 }) => <S size={size}><path d="M22 2 11 13M22 2l-7 20-4-9-9-4Z" /></S>
export const IconDoc = ({ size = 15 }) => <S size={size}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></S>
export const IconDrag = ({ size = 16 }) => <S size={size}><circle cx="9" cy="6" r="1" fill="currentColor" /><circle cx="15" cy="6" r="1" fill="currentColor" /><circle cx="9" cy="12" r="1" fill="currentColor" /><circle cx="15" cy="12" r="1" fill="currentColor" /><circle cx="9" cy="18" r="1" fill="currentColor" /><circle cx="15" cy="18" r="1" fill="currentColor" /></S>
export const IconError = ({ size = 16 }) => <S size={size}><circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.16" /><path d="M12 7v6M12 16.5v.1" /></S>
export const IconCode = ({ size = 28 }) => <S size={size}><path d="m16 18 6-6-6-6M8 6l-6 6 6 6" /></S>
export const IconFriendly = ({ size = 16 }) => <S size={size}><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3 3 0 0 1 0 7M18 14.5c2 .8 3 2.8 3 5.5" /></S>
export const IconEnemy = ({ size = 16 }) => <S size={size}><path d="M12 3 4 6v6c0 5 3.4 8.2 8 9 4.6-.8 8-4 8-9V6Z" /><path d="M12 3v18" /></S>
export const IconEarth = ({ size = 16 }) => <S size={size}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z" /></S>
