export type GameState = 'START_MENU' | 'SELECT_COUNTRY' | 'WARM_UP' | 'COUNTDOWN' | 'RACING' | 'FINISHED' | 'FOUL_START';

export type GameMode = 'SPRINT' | 'LONG_JUMP';

export interface Country {
  code: string;
  name: string;
  primaryColor: string; // Hex code for t-shirt
  secondaryColor: string; // Hex code for shorts
  textColor: string; // Text color for UI
  emoji: string;
  flagUrl?: string; // Optional SVG flag or we can use emoji
}

export interface Runner {
  id: string;
  name: string;
  country: Country;
  isUser: boolean;
  lane: number;
  
  // Physics & Position
  position: number; // Distance in meters (0 to 100)
  speed: number;    // Current speed in m/s
  acceleration: number;
  
  // Animation state
  runCycle: number; // 0 to 2*Math.PI
  animationSpeed: number;
  state: 'idle' | 'set' | 'running' | 'jumping' | 'landed' | 'finished' | 'celebrating' | 'foul';
  
  // Timing / Jump Data
  reactionTime: number; // in seconds (e.g. 0.12 - 0.25)
  finishTime?: number;  // final time in seconds
  rank?: number;

  // Long Jump Specifics
  jumpDistance?: number; // Measured jump distance in meters
  takeoffPosition?: number; // Exact Z position of takeoff
  jumpAngle?: number;    // Angle in degrees
  isFoul?: boolean;      // Did they commit a foul?
}

export interface RaceResult {
  rank: number;
  lane: number;
  name: string;
  country: Country;
  isUser: boolean;
  time?: number;
  jumpDistance?: number;
  isFoul?: boolean;
  isNewWR: boolean;
  isNewPB: boolean;
}

export const COUNTRIES: Country[] = [
  { code: 'JAM', name: 'Jamaica', primaryColor: '#FED100', secondaryColor: '#009B3A', textColor: '#000000', emoji: '🇯🇲' },
  { code: 'USA', name: 'United States', primaryColor: '#0A3161', secondaryColor: '#B31942', textColor: '#FFFFFF', emoji: '🇺🇸' },
  { code: 'GBR', name: 'Great Britain', primaryColor: '#FFFFFF', secondaryColor: '#00247D', textColor: '#00247D', emoji: '🇬🇧' },
  { code: 'CAN', name: 'Canada', primaryColor: '#FF0000', secondaryColor: '#FFFFFF', textColor: '#FFFFFF', emoji: '🇨🇦' },
  { code: 'GER', name: 'Germany', primaryColor: '#2B2B2B', secondaryColor: '#D01C1F', textColor: '#FFCC00', emoji: '🇩🇪' },
  { code: 'JPN', name: 'Japan', primaryColor: '#FFFFFF', secondaryColor: '#E60012', textColor: '#E60012', emoji: '🇯🇵' },
  { code: 'AUS', name: 'Australia', primaryColor: '#00843D', secondaryColor: '#FFCD00', textColor: '#FFCD00', emoji: '🇦🇺' },
  { code: 'NGR', name: 'Nigeria', primaryColor: '#008751', secondaryColor: '#FFFFFF', textColor: '#FFFFFF', emoji: '🇳🇬' },
  { code: 'BRA', name: 'Brazil', primaryColor: '#009739', secondaryColor: '#FEDD00', textColor: '#FEDD00', emoji: '🇧🇷' },
  { code: 'KEN', name: 'Kenya', primaryColor: '#18573A', secondaryColor: '#9E242B', textColor: '#FFFFFF', emoji: '🇰🇪' },
  { code: 'ESP', name: 'Spain', primaryColor: '#C60B1E', secondaryColor: '#FFC400', textColor: '#FFC400', emoji: '🇪🇸' },
  { code: 'CHN', name: 'China', primaryColor: '#DE2910', secondaryColor: '#FFDE00', textColor: '#FFDE00', emoji: '🇨🇳' },
];

export const WORLD_RECORD = 9.58; // Usain Bolt, 2009 Berlin
export const LONG_JUMP_WORLD_RECORD = 8.95; // Mike Powell, 1991 Tokyo
export const GAME_MIN_TIME = 9.40; // Hard physical limit for gameplay realism

