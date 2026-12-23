import type { CSSProperties } from 'react';

export type ActiveHeldKind =
  | 'primary'
  | 'secondary'
  | 'knife'
  | 'c4'
  | 'smoke'
  | 'flash'
  | 'he'
  | 'molotov'
  | 'decoy'
  | 'zeus'
  | 'none';

const PISTOL_KW = [
  'glock',
  'usp',
  'p2000',
  'p250',
  'elite',
  'dual',
  'five-seven',
  'fiveseven',
  'tec-9',
  'tec9',
  'cz75',
  'deagle',
  'desert eagle',
  'revolver',
  'r8',
];

export function classifyActiveHeld(weaponName: string | undefined): ActiveHeldKind {
  if (!weaponName) return 'none';
  const n = weaponName.toLowerCase().trim();
  if (!n) return 'none';
  if (n.includes('c4')) return 'c4';
  if (n.includes('smoke')) return 'smoke';
  if (n.includes('flash')) return 'flash';
  if (n.includes('he grenade') || n.includes('high explosive') || n === 'hegrenade') return 'he';
  if (n.includes('molotov') || n.includes('incendiary') || n === 'inferno') return 'molotov';
  if (n.includes('decoy')) return 'decoy';
  if (n.includes('zeus') || n === 'taser') return 'zeus';
  if (
    n.includes('knife') ||
    n.includes('bayonet') ||
    n.includes('karambit') ||
    n.includes('daggers') ||
    n.includes('stiletto') ||
    n.includes('talon') ||
    n.includes('ursus') ||
    n.includes('kukri') ||
    n.includes('navaja') ||
    n.includes('nomad') ||
    n.includes('paracord') ||
    n.includes('survival') ||
    n.includes('skeleton') ||
    n.includes('bowie') ||
    n.includes('falchion') ||
    n.includes('huntsman') ||
    n.includes('gut') ||
    n.includes('flip') ||
    n.includes('butterfly') ||
    n.includes('classic')
  ) {
    return 'knife';
  }
  if (PISTOL_KW.some((k) => n.includes(k))) return 'secondary';
  return 'primary';
}

// 完整映射 demoparser2 显示名 & 内部事件名 -> /icons/cs2/<key>.svg
export function weaponToCs2IconKey(weaponName: string | undefined): string | null {
  if (!weaponName) return null;
  const n = weaponName.toLowerCase().replace(/^weapon_/, '').trim();
  if (!n) return null;

  // Rifles & Snipers
  if (n.includes('ak-47') || n === 'ak47') return 'ak47';
  if (n.includes('m4a1-s') || n === 'm4a1_silencer' || n === 'm4a1_silencer_off') return 'm4a1_silencer';
  if (n.includes('m4a4') || n === 'm4a1') return 'm4a1';
  if (n === 'aug') return 'aug';
  if (n.includes('sg 553') || n === 'sg556' || n === 'sg553') return 'sg556';
  if (n.includes('famas')) return 'famas';
  if (n.includes('galil')) return 'galilar';
  if (n === 'awp') return 'awp';
  if (n.includes('ssg 08') || n === 'ssg08' || n.includes('scout')) return 'ssg08';
  if (n.includes('scar-20') || n === 'scar20') return 'scar20';
  if (n === 'g3sg1') return 'g3sg1';

  // SMGs, Shotguns, Heavy
  if (n.includes('mac-10') || n === 'mac10') return 'mac10';
  if (n === 'mp9') return 'mp9';
  if (n === 'mp7') return 'mp7';
  if (n.includes('mp5')) return 'mp5sd';
  if (n.includes('ump')) return 'ump45';
  if (n === 'p90') return 'p90';
  if (n.includes('bizon')) return 'bizon';
  if (n === 'nova') return 'nova';
  if (n.includes('xm1014')) return 'xm1014';
  if (n.includes('mag-7') || n === 'mag7') return 'mag7';
  if (n.includes('sawed')) return 'sawedoff';
  if (n === 'm249') return 'm249';
  if (n === 'negev') return 'negev';

  // Pistols & Special
  if (n.includes('glock')) return 'glock';
  if (n.includes('usp')) return 'usp_silencer';
  if (n.includes('p2000') || n === 'hkp2000') return 'hkp2000';
  if (n.includes('dual') || n === 'elite') return 'elite';
  if (n === 'p250') return 'p250';
  if (n.includes('five-seven') || n === 'fiveseven') return 'fiveseven';
  if (n.includes('tec-9') || n === 'tec9') return 'tec9';
  if (n.includes('cz75')) return 'cz75a';
  if (n.includes('desert eagle') || n === 'deagle') return 'deagle';
  if (n.includes('revolver') || n === 'r8') return 'revolver';
  if (n.includes('zeus') || n === 'taser') return 'taser';

  // Grenades & Equipment
  if (n.includes('smoke')) return 'smokegrenade';
  if (n.includes('flash')) return 'flashbang';
  if (n.includes('high explosive') || n.includes('he grenade') || n === 'hegrenade') return 'hegrenade';
  if (n.includes('incendiary') || n === 'incgrenade') return 'incgrenade';
  if (n.includes('molotov') || n === 'inferno') return 'molotov';
  if (n.includes('decoy')) return 'decoy';
  if (n.includes('c4')) return 'c4';
  if (n.includes('defuser')) return 'defuser';
  if (n === 'armor_helmet') return 'armor_helmet';
  if (n === 'armor') return 'armor';

  // Knives (精确匹配各种刀型原版剪影)
  if (n.includes('m9')) return 'knife_m9_bayonet';
  if (n.includes('bayonet')) return 'bayonet';
  if (n.includes('karambit')) return 'knife_karambit';
  if (n.includes('butterfly')) return 'knife_butterfly';
  if (n.includes('flip')) return 'knife_flip';
  if (n.includes('gut')) return 'knife_gut';
  if (n.includes('huntsman') || n.includes('tactical')) return 'knife_tactical';
  if (n.includes('falchion')) return 'knife_falchion';
  if (n.includes('bowie')) return 'knife_survival_bowie';
  if (n.includes('daggers') || n.includes('push')) return 'knife_push';
  if (n.includes('ursus')) return 'knife_ursus';
  if (n.includes('navaja') || n.includes('gypsy')) return 'knife_gypsy_jackknife';
  if (n.includes('stiletto')) return 'knife_stiletto';
  if (n.includes('talon') || n.includes('widowmaker')) return 'knife_widowmaker';
  if (n.includes('classic') || n.includes('css')) return 'knife_css';
  if (n.includes('paracord') || n.includes('cord')) return 'knife_cord';
  if (n.includes('survival') || n.includes('canis')) return 'knife_canis';
  if (n.includes('nomad') || n.includes('outdoor')) return 'knife_outdoor';
  if (n.includes('skeleton')) return 'knife_skeleton';
  if (n.includes('kukri')) return 'knife_kukri';
  if (n === 'knife_t') return 'knife_t';
  if (n.includes('knife')) return 'knife';

  return null;
}

export function getWeaponMaxClip(weaponName: string | undefined): number | null {
  if (!weaponName) return null;
  const n = weaponName.toLowerCase().replace(/^weapon_/, '').trim();
  if (!n) return null;
  if (classifyActiveHeld(n) === 'knife' || classifyActiveHeld(n) === 'c4') return null;

  const table: Array<[string[], number]> = [
    [['ak-47', 'ak47'], 30],
    [['m4a4'], 30],
    [['m4a1-s', 'm4a1_silencer'], 20],
    [['m4a1'], 30],
    [['aug'], 30],
    [['sg 553', 'sg556'], 30],
    [['famas'], 25],
    [['galil'], 35],
    [['awp'], 5],
    [['ssg 08', 'ssg08', 'scout'], 10],
    [['scar-20', 'scar20', 'g3sg1'], 20],
    [['mac-10', 'mac10'], 30],
    [['mp9'], 30],
    [['mp7'], 30],
    [['mp5'], 30],
    [['ump-45', 'ump45'], 25],
    [['p90'], 50],
    [['bizon'], 64],
    [['nova'], 8],
    [['xm1014'], 7],
    [['mag-7', 'mag7'], 5],
    [['sawed'], 7],
    [['m249'], 100],
    [['negev'], 150],
    [['glock'], 20],
    [['usp'], 12],
    [['p2000', 'hkp2000'], 13],
    [['dual', 'elite'], 30],
    [['p250'], 13],
    [['five-seven', 'fiveseven'], 20],
    [['tec-9', 'tec9'], 18],
    [['cz75'], 12],
    [['deagle', 'desert eagle'], 7],
    [['revolver', 'r8'], 8],
    [['zeus'], 1],
  ];

  for (const [keys, cap] of table) {
    if (keys.some((k) => n.includes(k))) return cap;
  }
  return null;
}

// 通用 CS2 原版 Panorama SVG 着色组件（基于 mask-image，随 currentColor 自动变色）
export function Cs2Icon({
  iconKey,
  className = 'h-3.5 w-8',
  title,
}: {
  iconKey: string;
  className?: string;
  title?: string;
}) {
  const url = `/icons/cs2/${iconKey}.svg`;
  const style: CSSProperties = {
    backgroundColor: 'currentColor',
    WebkitMaskImage: `url("${url}")`,
    WebkitMaskRepeat: 'no-repeat',
    WebkitMaskPosition: 'center',
    WebkitMaskSize: 'contain',
    maskImage: `url("${url}")`,
    maskRepeat: 'no-repeat',
    maskPosition: 'center',
    maskSize: 'contain',
  };
  return (
    <span
      role="img"
      aria-label={title || iconKey}
      title={title}
      className={`inline-block shrink-0 ${className}`}
      style={style}
    />
  );
}

export function ArmorIcon({
  helmet,
  className = 'h-3.5 w-3.5',
}: {
  helmet: boolean;
  className?: string;
}) {
  return <Cs2Icon iconKey={helmet ? 'armor_helmet' : 'armor'} className={className} />;
}

export function DefuseKitIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return <Cs2Icon iconKey="defuser" className={className} />;
}

export function C4Icon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return <Cs2Icon iconKey="c4" className={className} />;
}

export function AmmoIcon({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
      <path d="M5 14V6.5C5 4.2 6.5 2 8 1.2C9.5 2 11 4.2 11 6.5V14H5ZM5 12H11" />
    </svg>
  );
}

export function UtilityIcon({
  type,
  className = 'h-3.5 w-3',
}: {
  type: 'smoke' | 'flash' | 'he' | 'molotov' | 'decoy';
  className?: string;
}) {
  const key =
    type === 'smoke'
      ? 'smokegrenade'
      : type === 'flash'
        ? 'flashbang'
        : type === 'he'
          ? 'hegrenade'
          : type === 'decoy'
            ? 'decoy'
            : 'molotov';
  return <Cs2Icon iconKey={key} className={className} />;
}

export function WeaponIcon({
  weapon,
  className = 'h-3.5 w-8',
}: {
  weapon: string | undefined;
  className?: string;
}) {
  const key = weaponToCs2IconKey(weapon);
  if (!key) return null;
  return <Cs2Icon iconKey={key} className={className} title={weapon} />;
}
