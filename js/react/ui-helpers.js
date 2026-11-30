/* ============================================================================
 * SafeShelf React UI — Shared Design Primitives & Helpers
 * ============================================================================ */
(function () {
  const h = React.createElement;
  const Fragment = React.Fragment;

  const JAR_FILLS = ['#EFE5C8', '#D5EBDD', '#F3C5B8', '#F8DFA0'];
  const CATEGORY_COLORS = {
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

  const FORM_CATEGORIES = [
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

  function jarFillFor(item) {
    const key = String((item && (item.name || item.category)) || 'ss');
    let sum = 0;
    for (let i = 0; i < key.length; i++) sum += key.charCodeAt(i);
    return JAR_FILLS[sum % JAR_FILLS.length];
  }

  function LogoMark({ size = 30 }) {
    return h('svg', { width: size, height: size, viewBox: '0 0 30 30', 'aria-hidden': 'true' },
      h('rect', { x: 3, y: 4, width: 24, height: 3, rx: 1.5, fill: '#14261D' }),
      h('rect', { x: 3, y: 14, width: 24, height: 3, rx: 1.5, fill: '#14261D' }),
      h('rect', { x: 3, y: 24, width: 24, height: 3, rx: 1.5, fill: '#14261D' }),
      h('rect', { x: 7, y: 8, width: 5, height: 6, rx: 1.5, fill: '#D8452B' }),
      h('rect', { x: 14, y: 18, width: 5, height: 6, rx: 1.5, fill: '#3E8E5A' }),
      h('rect', { x: 20, y: 8, width: 4, height: 6, rx: 1.5, fill: '#F2B632' })
    );
  }

  function JarSvg({ size = 40, fill = '#EFE5C8', style = {} }) {
    return h('svg', {
      width: size,
      height: size,
      viewBox: '0 0 40 40',
      'aria-hidden': 'true',
      style: Object.assign({ flex: 'none', verticalAlign: 'middle' }, style)
    },
      h('rect', { x: 11, y: 3, width: 18, height: 6, rx: 2, fill: '#14261D' }),
      h('rect', { x: 7, y: 9, width: 26, height: 28, rx: 7, fill: fill, stroke: '#14261D', strokeWidth: 2 }),
      h('rect', { x: 12, y: 18, width: 16, height: 10, rx: 2, fill: '#FFFFFF', opacity: 0.85 })
    );
  }

  function ProductVisual({ item, size = 40, className = 'ss-thumb' }) {
    const [failed, setFailed] = React.useState(false);
    const rawImg = typeof resolveProductImage === 'function' ? resolveProductImage(item) : (item && (item.imageUrl || item.image));
    const safeUrl = rawImg && typeof safeImageURL === 'function' ? safeImageURL(rawImg) : '';

    React.useEffect(() => {
      setFailed(false);
    }, [safeUrl]);

    if (safeUrl && !failed) {
      return h('img', {
        src: safeUrl,
        alt: (item && item.name) || 'Product',
        className: className,
        style: { width: size, height: size },
        loading: 'lazy',
        onError: () => setFailed(true)
      });
    }
    return h(JarSvg, { size: size, fill: jarFillFor(item) });
  }

  function StatusPill({ tone = 'm', label }) {
    return h('span', { className: `t ${tone}` }, label);
  }

  function SubpageHeader({ eyebrow, titlePrefix, titleAccent, action }) {
    return h('section', { className: 'ss-subpage-banner' },
      h('div', null,
        h('div', { className: 'eb' }, eyebrow),
        h('h1', { className: 't1' },
          titlePrefix,
          titleAccent ? h('i', { style: { color: '#D8452B' } }, titleAccent) : null
        )
      ),
      action || null,
      h('div', { className: 'ss-banner-jars', 'aria-hidden': 'true' },
        h('span', { className: 'ss-banner-jar', style: { height: 18, background: '#D8452B' } }),
        h('span', { className: 'ss-banner-jar', style: { height: 24, background: '#3E8E5A' } }),
        h('span', { className: 'ss-banner-jar', style: { height: 14, background: '#F2B632' } })
      )
    );
  }

  function parseLocalDate(dateStr) {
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

  function formatShortDate(dateStr) {
    const d = parseLocalDate(dateStr);
    if (!d) return '—';
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  function formatFullDate(dateStr) {
    const d = parseLocalDate(dateStr);
    if (!d) return 'No date';
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatMonthYear(dateStr) {
    const d = parseLocalDate(dateStr);
    if (!d) return '—';
    return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  }

  function formatHeroToday() {
    return new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  function getExpiryVisualMeta(item) {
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

  function buildActiveNotifications(productsList, dismissedKeys, reminderDays = 7, notificationsEnabled = true) {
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

  function validateProductData(formData) {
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

  function formatShelfLifeLabel(days) {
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

  function getSuggestedDaysForCategory(categoryName) {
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

  window.SafeShelfUI = {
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
})();
