export type NavTab = 'home' | 'shopping' | 'history' | 'reports' | 'profile';

export type ItemStatus = 'pending' | 'purchased' | 'partial' | 'unavailable' | 'not_purchased' | 'substituted';
export type PriceSource = 'none' | 'user' | 'history' | 'ai' | 'verified';
export type PriceConfidence = 'low' | 'medium' | 'high' | 'none';
export type SessionStatus = 'planning' | 'estimating' | 'shopping' | 'finishing' | 'completed';
export type TripWorkflowStatus =
  | 'draft'
  | 'list_incomplete'
  | 'ready_for_estimate'
  | 'estimate_reviewed'
  | 'shopping_in_progress'
  | 'bills_need_review'
  | 'ready_to_finish'
  | 'completed';
export type BillStatus =
  | 'uploaded'
  | 'pending_review'
  | 'needs_correction'
  | 'verified'
  | 'unverified'
  | 'duplicate'
  | 'void'
  | 'excluded'
  | 'failed';
export type ThemePreference = 'light' | 'dark' | 'system';

export const STANDARD_UNITS = [
  'kg',
  'g',
  'litre',
  'ml',
  'packet',
  'piece',
  'dozen',
  'box',
  'bottle',
  'bundle',
] as const;

export const GROCERY_CATEGORIES = [
  'Grains & Atta',
  'Dal & Pulses',
  'Vegetables',
  'Fruits',
  'Dairy & Eggs',
  'Oil & Ghee',
  'Spices & Masala',
  'Grocery & Staples',
  'Snacks & Beverages',
  'Household',
  'Personal Care',
  'Other',
] as const;

export const DEFAULT_LIST_PRESETS = [
  { name: 'Monthly Grocery', category: 'Grocery & Staples', notes: 'Staples, grains, dal, oil, and masala' },
  { name: 'Vegetables', category: 'Vegetables', notes: 'Fresh sabzi and greens' },
  { name: 'Household', category: 'Household', notes: 'Cleaning and home essentials' },
  { name: 'Personal', category: 'Personal Care', notes: 'Toiletries and daily care' },
  { name: 'Weekly Shopping', category: 'Dairy & Eggs', notes: 'Milk, bread, eggs, and top-ups' },
];

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  pending: 'Pending',
  purchased: 'Purchased',
  partial: 'Partially Purchased',
  unavailable: 'Unavailable',
  not_purchased: 'Not Purchased',
  substituted: 'Substituted',
};

export const TRIP_WORKFLOW_LABELS: Record<TripWorkflowStatus, string> = {
  draft: 'Draft',
  list_incomplete: 'List Incomplete',
  ready_for_estimate: 'Ready for Estimate',
  estimate_reviewed: 'Estimate Reviewed',
  shopping_in_progress: 'Shopping In Progress',
  bills_need_review: 'Bills Need Review',
  ready_to_finish: 'Ready to Finish',
  completed: 'Completed',
};

export const PRICE_SOURCE_LABELS: Record<PriceSource, string> = {
  none: 'No price',
  user: 'Entered',
  history: 'Past purchase',
  ai: 'AI estimate',
  verified: 'Local quote',
};

export const BILL_STATUS_LABELS: Record<BillStatus, string> = {
  uploaded: 'Needs Review',
  pending_review: 'Needs Review',
  needs_correction: 'Check total',
  verified: 'Verified',
  unverified: 'Needs Review',
  duplicate: 'Duplicate',
  void: 'Void',
  excluded: 'Excluded',
  failed: 'Extraction Failed',
};

export interface PantryQueueItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  category: string;
  urgency?: 'urgent' | 'normal';
  createdAt: number;
  updatedAt?: number;
}

export interface WhatsAppContact {
  id: string;
  name: string;
  phone: string;
  createdAt: number;
  updatedAt?: number;
}

export interface UserProfile {
  ownerId: string;
  displayName: string;
  email?: string;
  photoURL?: string;
  phone?: string;
  profileNote?: string;
  currency: 'INR';
  preferredUnits: 'metric' | 'household';
  language: 'en' | 'hi-en';
  theme: ThemePreference;
  monthlyBudget: number;
  defaultShop?: string;
  state?: string;
  district?: string;
  locality?: string;
  postalCode?: string;
  preferredMarket?: string;
  nextShopTargetDate?: string;
  driveFolderId?: string;
  driveAccountEmail?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShoppingList {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  notes: string;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShoppingItem {
  id: string;
  ownerId: string;
  listId: string;
  name: string;
  quantity: number;
  unit: string;
  brand?: string;
  category: string;
  notes: string;
  status: ItemStatus;
  excludedFromEstimate: boolean;
  priceUnavailable?: boolean;
  estimatedUnitPrice: number;
  estimatedTotal: number;
  priceSource: PriceSource;
  priceConfidence: PriceConfidence;
  actualQuantity: number;
  actualUnitPrice: number;
  actualTotal: number;
  shopName: string;
  substituteName: string;
  sessionId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShoppingSession {
  id: string;
  ownerId: string;
  title: string;
  status: SessionStatus;
  stage: number;
  selectedListIds: string[];
  shopNames: string[];
  estimatedTotal: number;
  calculatedActualTotal: number;
  finalActualTotal: number;
  finalAdjustmentNote: string;
  purchasedCount: number;
  pendingCount: number;
  billCount: number;
  unverifiedBillCount: number;
  savingsOrOverspend: number;
  notes: string;
  completedAtMs: number;
  tripDate: string;
  estimateReviewed?: boolean;
  estimateSkipped?: boolean;
  estimateOutdated?: boolean;
  estimateItemsSignature?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActualPurchase {
  id: string;
  ownerId: string;
  sessionId: string;
  sourceItemId: string;
  itemName: string;
  category: string;
  plannedQuantity: number;
  quantityPurchased: number;
  unit: string;
  estimatedUnitPrice: number;
  estimatedTotal: number;
  unitPrice: number;
  totalPrice: number;
  shopName: string;
  status: ItemStatus;
  substituteName: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BillLineItem {
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  itemDiscount?: number;
  totalPrice: number;
  category: string;
  matchedItemId?: string;
}

export interface BillMathIssue {
  code: string;
  severity: 'critical' | 'warning';
  message: string;
  lineIndex?: number;
  expectedAmount?: number;
  actualAmount?: number;
  difference?: number;
}

export interface BillMathValidationResult {
  status: 'passed' | 'mismatch';
  varianceLevel?: 'match' | 'rounding' | 'minor' | 'major';
  toleranceRupees: number;
  lineCount: number;
  linesGrossAmount: number;
  itemDiscountsAmount: number;
  lineTotalSum: number;
  printedSubtotal: number;
  taxAmount: number;
  taxAppliedToTotal: number;
  taxInclusive: boolean;
  billDiscountAmount: number;
  otherChargesAmount: number;
  adjustmentsAmount: number;
  roundOffAmount: number;
  calculatedPayable: number;
  printedPayable: number;
  difference: number;
  hasLineMultiplicationErrors: boolean;
  criticalCount: number;
  warningCount: number;
  issues: BillMathIssue[];
}

export interface BillAuditEntry {
  at: string;
  action: 'ocr_extracted' | 'manual_entry' | 'corrected' | 'verified' | 'excluded' | 'restored' | 'marked_duplicate';
  note: string;
}

export interface Bill {
  id: string;
  ownerId: string;
  sessionId: string;
  shopName: string;
  receiptNumber?: string;
  purchaseDate: string;
  subtotal: number;
  tax: number;
  discount: number;
  otherCharges?: number;
  roundOff?: number;
  adjustments?: number;
  taxInclusive?: boolean;
  totalAmount: number;
  itemsSum: number;
  status: BillStatus;
  includedInActual?: boolean;
  duplicateOfBillId?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  imageHash: string;
  receiptId: string;
  lineItems: BillLineItem[];
  notes: string;
  discrepancyFlag: boolean;
  mathStatus?: 'passed' | 'mismatch';
  mathDifference?: number;
  ocrSnapshotJson?: string;
  verificationHistory?: BillAuditEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReceiptMeta {
  id: string;
  ownerId: string;
  billId: string;
  sessionId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  imageHash: string;
  storageUrl: string;
  driveFileId?: string;
  driveFolderId?: string;
  storageMode: 'google_drive' | 'cloud' | 'device_local';
  createdAt?: unknown;
}

export interface PriceHistoryEntry {
  id: string;
  ownerId: string;
  itemKey: string;
  itemName: string;
  category: string;
  originalQuantity: number;
  originalUnit: string;
  originalTotal: number;
  baseUnit: string;
  pricePerBaseUnit: number;
  shopName: string;
  sessionId: string;
  purchasedDate: string;
  createdAt?: unknown;
}

export interface LocalQuote {
  id: string;
  ownerId: string;
  itemKey: string;
  itemName: string;
  quantity: number;
  unit: string;
  baseUnit: string;
  priceTotal: number;
  pricePerBaseUnit: number;
  shopName: string;
  locality: string;
  sourceUrl: string;
  checkedDate: string;
  createdAt?: unknown;
}

export interface EstimateVersion {
  id: string;
  ownerId: string;
  sessionId: string;
  label: string;
  totalEstimated: number;
  itemCount: number;
  sourceSummary: string;
  createdAt?: unknown;
}

export interface ParsedDraftItem {
  tempId: string;
  rawText: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  brand?: string;
  category: string;
  needsReview: boolean;
  missingFields: string[];
  note: string;
  include: boolean;
}

export interface AuditEvent {
  id: string;
  ownerId: string;
  eventType: 'trip_completed' | 'trip_deleted' | 'bill_verified' | 'export_csv' | 'export_pdf' | 'list_deleted' | 'drive_upload' | 'estimate_snapshot';
  summary: string;
  refId: string;
  createdAt?: unknown;
}

export const FIELD_LIMITS = {
  displayName: 100,
  listName: 80,
  itemName: 100,
  category: 60,
  unit: 32,
  notes: 300,
  sessionNotes: 400,
  shopName: 100,
  billShopName: 120,
  sessionTitle: 100,
  billLineItems: 120,
} as const;
