import type {
  CardTemplate,
  LogoMarkPosition,
  LogoStyle,
  StampShape,
  StampIcon,
  StampStyle,
} from './branding.js';
export type Language = 'ar' | 'en';
export interface Branch {
  id: string;
  name: string;
}
export interface Grant {
  id: string;
  merchant_id: string;
  role: 'owner' | 'manager' | 'cashier';
  max_qty: number;
  name: string;
  slug: string;
  status: string;
  timezone: string;
  primary_color: string;
  logo_asset_id?: string | null;
  services?: 'both' | 'loyalty' | 'menu';
  branches: Branch[];
}
export interface Session {
  user: {
    id: string;
    email: string | null;
    displayName?: string;
    deviceBound?: boolean;
    /** Staff session only: this browser also holds an active customer card. */
    customerCardHere?: boolean;
    role: 'platform_admin' | 'platform_support' | 'customer';
    mfaVerified: boolean;
    mfaRequired?: boolean;
    passwordChangeRequired?: boolean;
  };
  csrfToken: string;
  grants: Grant[];
  /** Owns a self-service shop draft that is not published yet. */
  onboarding?: boolean;
}
export interface CardData {
  stamp_ink?: { ledgerId: string; ordinal: number }[];
  logo_asset_id?: string | null;
  logo_url?: string;
  logo_style?: LogoStyle;
  logo_size?: number;
  /** "Your logo" edition placement. */
  logo_mark_position?: LogoMarkPosition;
  logo_mark_bleed?: number;
  id: string;
  merchant_id: string;
  merchant_name: string;
  alias: string;
  program_name: string;
  threshold: number;
  balance: number;
  primary_color: string;
  accent_color: string;
  surface_color: string;
  template: CardTemplate;
  stamp_shape?: StampShape;
  stamp_icon?: StampIcon;
  stamp_style?: StampStyle;
  reward_title: string;
  revision: number;
  cycle_number?: number;
  cycle_renewed_at?: string | null;
  display_balance?: number;
  pending_rewards?: number;
}
export interface ApiFailure {
  error: {
    code: string;
    requestId?: string;
    retryable?: boolean;
    fields?: { path: string; code: string; limit?: number; of?: string }[];
  };
}
export interface SavedCard extends CardData {
  card_number?: string | null;
  merchant_slug: string;
  program_id: string;
  program_version_id: string;
  program_version: number;
  reward_terms: string;
  status: string;
  merchant_status: string;
  earning_active: boolean;
  joined_at: string;
  /** The shop's live digital menu, when it has one. */
  menu_code?: string | null;
}
export interface Reward {
  id: string;
  title: string;
  terms: string;
  status: 'available' | 'redeemed' | 'expired' | 'voided';
  earned_at: string;
  expires_at: string;
  redeemed_at: string | null;
}
export interface AwardResult {
  operationId: string;
  transactionId: string;
  reference: string;
  // Null for a stamp approved from a scan request: its receipt is a note, not a unique purchase.
  purchaseId: string | null;
  // Scan approvals only: the same receipt was already used at this shop (a warning, never a refusal).
  receiptAlreadyUsed?: boolean;
  membershipId: string;
  quantity: number;
  balanceAfter: number;
  accountRevision: number;
  rewardGrants: Reward[];
  committedAt: string;
  source: string;
}
