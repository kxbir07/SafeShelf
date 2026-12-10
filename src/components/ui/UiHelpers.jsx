/* ============================================================================
 * SafeShelf React UI — Shared Design Primitives & Helpers (JSX)
 * Migrated from js/react/ui-helpers.js in Phase 2A.
 * Preserves window.SafeShelfUI bridge (including h & Fragment) for remaining
 * legacy React.createElement() modules until subsequent Phase 2 steps.
 * ============================================================================ */

/* global React, DashboardModule, StorageModule, resolveProductImage, safeImageURL */

const h = React.createElement;
const Fragment = React.Fragment;

export const JAR_FILLS = ['#EFE5C8', '#D5EBDD', '#F3C5B8', '#F8DFA0'];

export const CATEGORY_COLORS = {
  Fruits: '#D8452B',
  Vegetables: '#3E8E5A',
  Dairy: '#4F5F55',
  'Dairy, Bread & Eggs': '#4F5F55',
  Cleaning: '#8A7A4A',
  'Cleaning & Household': '#8A7A4A',
  'Food Grains': '#E09A00',
  'Atta, Rice & Dal': '#E09A00',
  Condiments: '#A8321C',
  'Masala, Oil & More': '#A8321C',
  'Breakfast & Spreads': '#F2B632',
  Cosmetics: '#7A1F0E',
  'Personal Care': '#7A1F0E',
  Appliances: '#14261D',
  'Home & Kitchen': '#14261D',
  Medicine: '#D8452B',
  'Health Essentials': '#D8452B',
  Other: '#4F5F55'
};

export const FORM_CATEGORIES = [
  'Fruits',
  'Vegetables',
  'Dairy',
  'Dairy, Bread & Eggs',
  'Food Grains',
  'Atta, Rice & Dal',
  'Condiments',
  'Masala, Oil & More',
  'Breakfast & Spreads',
  'Cleaning',
  'Cleaning & Household',
  'Cosmetics',
  'Personal Care',
  'Appliances',
  'Home & Kitchen',
  'Medicine',
  'Health Essentials',
  'Other'
];

// Deterministic warm jar fill color derived from item name/category when no photo is available
export function jarFillFor(item) {
  const key = String((item && (item.name || item.category)) || 'ss');
  let sum = 0;
  for (let i = 0; i < key.length; i++) sum += key.charCodeAt(i);
  return JAR_FILLS[sum % JAR_FILLS.length];
}

export function LogoMark({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" aria-hidden="true">
      <rect x={3} y={4} width={24} height={3} rx={1.5} fill="#14261D" />
      <rect x={3} y={14} width={24} height={3} rx={1.5} fill="#14261D" />
      <rect x={3} y={24} width={24} height={3} rx={1.5} fill="#14261D" />
      <rect x={7} y={8} width={5} height={6} rx={1.5} fill="#D8452B" />
      <rect x={14} y={18} width={5} height={6} rx={1.5} fill="#3E8E5A" />
      <rect x={20} y={8} width={4} height={6} rx={1.5} fill="#F2B632" />
    </svg>
  );
}

export function JarSvg({ size = 40, fill = '#EFE5C8', style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      style={{ flex: 'none', verticalAlign: 'middle', ...style }}
    >
      <rect x={11} y={3} width={18} height={6} rx={2} fill="#14261D" />
      <rect x={7} y={9} width={26} height={28} rx={7} fill={fill} stroke="#14261D" strokeWidth={2} />
      <rect x={12} y={18} width={16} height={10} rx={2} fill="#FFFFFF" opacity={0.85} />
    </svg>
  );
}

// Renders a sanitized product photo with automatic fallback to an illustrated pantry jar SVG on error
export function ProductVisual({ item, size = 40, className = 'ss-thumb' }) {
  const [failed, setFailed] = React.useState(false);
  const rawImg = typeof resolveProductImage === 'function' ? resolveProductImage(item) : (item && (item.imageUrl || item.image));
  const sanitized = rawImg && typeof safeImageURL === 'function' ? safeImageURL(rawImg) : '';
  const safeUrl = sanitized ? sanitized.replace(/^\.\/(dataset_assets|uploads)\//, '/$1/') : '';

  React.useEffect(() => {
    setFailed(false);
  }, [safeUrl]);

  if (safeUrl && !failed) {
    return (
      <img
        src={safeUrl}
        alt={(item && item.name) || 'Product'}
        className={className}
        style={{ width: size, height: size }}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }
  return <JarSvg size={size} fill={jarFillFor(item)} />;
}

export function StatusPill({ tone = 'm', label }) {
  return <span className={`t ${tone}`}>{label}</span>;
}

// Editorial banner shared across subpages (pilot component using Tailwind tw: utilities)
export function SubpageHeader({ eyebrow, titlePrefix, titleAccent, action }) {
  return (
    <section className="ss-subpage-banner">
      <div>
        <div className="eb">{eyebrow}</div>
        <h1 className="t1">
          {titlePrefix}
          {titleAccent ? <i className="tw:text-[#D8452B]">{titleAccent}</i> : null}
        </h1>
      </div>
      {action || null}
      <div className="ss-banner-jars" aria-hidden="true">
        <span className="ss-banner-jar tw:h-[18px] tw:bg-[#D8452B]" />
        <span className="ss-banner-jar tw:h-[24px] tw:bg-[#3E8E5A]" />
        <span className="ss-banner-jar tw:h-[14px] tw:bg-[#F2B632]" />
      </div>
    </section>
  );
}

// Parses YYYY-MM-DD strings in local timezone to avoid UTC off-by-one-day shifts
export function parseLocalDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3])) {
      return d;
    }
    return null;
  }
  const parsed = new Date(dateStr);
  return isNaN(parsed.getTime()) ? null : parsed;
}

export function formatShortDate(dateStr) {
  const d = parseLocalDate(dateStr);
  if (!d) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function formatFullDate(dateStr) {
  const d = parseLocalDate(dateStr);
  if (!d) return 'No date';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatMonthYear(dateStr) {
  const d = parseLocalDate(dateStr);
  if (!d) return '—';
  return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}

export function formatHeroToday() {
  return new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

// Computes badge tone, relative expiry message, and timeline dot color for a pantry item
export function getExpiryVisualMeta(item) {
  const days = DashboardModule.getDaysRemaining(item.expiryDate);
  const isOut = StorageModule.isOutOfStock(item.quantity);
  const isLow = StorageModule.isLowStock(item.quantity, 1);

  if (days !== Infinity && days < 0) {
    const abs = Math.abs(days);
    return {
      days,
      tone: 'r',
      badgeLabel: 'Expired',
      relativeLabel: abs === 1 ? 'Expired yesterday' : `Expired ${abs} days ago`,
      shortLabel: `${abs}d ago`,
      dotColor: '#D8452B'
    };
  }
  if (days !== Infinity && days <= 3) {
    return {
      days,
      tone: 'a',
      badgeLabel: days === 0 ? 'Today' : (days === 1 ? '1 day left' : `${days} days left`),
      relativeLabel: days === 0 ? 'Expires today' : (days === 1 ? 'Expires tomorrow' : `Expires in ${days} days`),
      shortLabel: days === 0 ? 'today' : (days === 1 ? '1 day' : `${days} days`),
      dotColor: '#E09A00'
    };
  }
  if (days !== Infinity && days <= 7) {
    return {
      days,
      tone: 'a',
      badgeLabel: `${days} days`,
      relativeLabel: `Expires in ${days} days`,
      shortLabel: `${days} days`,
      dotColor: '#8A7A4A'
    };
  }
  if (isOut) {
    return {
      days,
      tone: 'm',
      badgeLabel: 'Out of stock',
      relativeLabel: 'Out of stock',
      shortLabel: '0 left',
      dotColor: '#7A1F0E'
    };
  }
  if (isLow) {
    return {
      days,
      tone: 'm',
      badgeLabel: 'Low stock',
      relativeLabel: `Running low (${item.quantity})`,
      shortLabel: 'low',
      dotColor: '#8A7A4A'
    };
  }
  return {
    days,
    tone: 'g',
    badgeLabel: 'Fresh',
    relativeLabel: days === Infinity ? 'No expiry set' : `${days} days left`,
    shortLabel: 'fresh',
    dotColor: '#3E8E5A'
  };
}

// Generates sorted expiry and low/out-of-stock notification objects excluding user-dismissed keys
export function buildActiveNotifications(productsList, dismissedKeys, reminderDays = 7, notificationsEnabled = true) {
  if (!notificationsEnabled) return [];
  const dismissed = new Set(dismissedKeys || []);
  const alerts = [];

  (productsList || []).forEach((item) => {
    const id = item.id || item._id;
    const days = DashboardModule.getDaysRemaining(item.expiryDate);
    if (days !== Infinity && days <= reminderDays && !dismissed.has(`expiry:${id}`)) {
      alerts.push({
        key: `expiry:${id}`,
        type: 'expiry',
        item,
        sortOrder: days,
        tone: days < 0 ? 'r' : 'a',
        tagLabel: days < 0 ? 'Expired' : (days <= 3 ? 'Urgent' : 'Upcoming'),
        headline: days < 0
          ? `${item.name} expired ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago`
          : (days === 0 ? `${item.name} expires today` : (days === 1 ? `${item.name} expires tomorrow` : `${item.name} expires in ${days} days`)),
        subline: `${item.category} · ${item.quantity}`
      });
    }

    const qtyNum = StorageModule.getNumericQuantity(item.quantity);
    if (qtyNum !== null && qtyNum <= 1 && !dismissed.has(`stock:${id}`)) {
      alerts.push({
        key: `stock:${id}`,
        type: 'stock',
        item,
        sortOrder: qtyNum === 0 ? -1 : 2,
        tone: 'm',
        tagLabel: qtyNum === 0 ? 'Out of stock' : 'Low stock',
        headline: qtyNum === 0 ? `${item.name} is out of stock` : `${item.name} is running low`,
        subline: qtyNum === 0 ? `${item.category} · ${item.quantity} · on your list` : `${item.category} · ${item.quantity} left`
      });
    }
  });

  alerts.sort((a, b) => a.sortOrder - b.sortOrder);
  return alerts;
}

// Client-side form validation matching server constraints before submitting product data
export function validateProductData(formData) {
  const errors = {};
  const nameVal = formData.name ? formData.name.trim() : '';
  if (!nameVal) {
    errors.name = 'Product name is required.';
  } else if (nameVal.length > 100) {
    errors.name = 'Name cannot exceed 100 characters.';
  }

  if (!formData.category || !formData.category.trim()) {
    errors.category = 'Please select a valid category.';
  }

  const qVal = formData.quantity ? String(formData.quantity).trim() : '';
  if (!qVal) {
    errors.quantity = 'Quantity is required.';
  } else if (qVal.startsWith('-')) {
    errors.quantity = 'Quantity must be 0 or more';
  } else if (!/[a-zA-Z0-9]/.test(qVal)) {
    errors.quantity = 'Quantity cannot contain only symbols.';
  }

  if (!formData.expiryDate) {
    errors.expiryDate = 'Expiry date is required.';
  } else if (isNaN(Date.parse(formData.expiryDate))) {
    errors.expiryDate = 'Invalid expiry date format.';
  }

  if (formData.warrantyDate && isNaN(Date.parse(formData.warrantyDate))) {
    errors.warrantyDate = 'Invalid warranty date format.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function formatShelfLifeLabel(days) {
  const n = Number(days) || 30;
  if (n >= 365) {
    const yrs = Math.round(n / 365);
    return yrs === 1 ? '12 months' : `${yrs * 12} months`;
  }
  if (n >= 60) {
    return `${Math.round(n / 30)} months`;
  }
  return `${n} days`;
}

// Estimates a sensible default shelf-life duration (in days) when autofilling by category
export function getSuggestedDaysForCategory(categoryName) {
  if (!categoryName) return 30;
  const c = categoryName.toLowerCase();
  if (c.includes('fruit')) return 7;
  if (c.includes('veg')) return 7;
  if (c.includes('dairy')) return 7;
  if (c.includes('grain') || c.includes('rice') || c.includes('dal') || c.includes('atta')) return 180;
  if (c.includes('condiment') || c.includes('masala') || c.includes('oil') || c.includes('breakfast')) return 180;
  if (c.includes('clean')) return 365;
  if (c.includes('cosmetic') || c.includes('personal')) return 365;
  if (c.includes('appliance') || c.includes('kitchen')) return 730;
  if (c.includes('medicine') || c.includes('health')) return 180;
  return 30;
}

const SafeShelfUI = {
  h,
  Fragment,
  JAR_FILLS,
  CATEGORY_COLORS,
  FORM_CATEGORIES,
  jarFillFor,
  LogoMark,
  JarSvg,
  ProductVisual,
  StatusPill,
  SubpageHeader,
  parseLocalDate,
  formatShortDate,
  formatFullDate,
  formatMonthYear,
  formatHeroToday,
  getExpiryVisualMeta,
  buildActiveNotifications,
  validateProductData,
  formatShelfLifeLabel,
  getSuggestedDaysForCategory
};

if (typeof window !== 'undefined') {
  window.SafeShelfUI = SafeShelfUI;
}

export default SafeShelfUI;
