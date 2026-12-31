export type LandingPageStatus = "draft" | "published" | "unpublished";
export type LandingPageTemplate = "direct_conversion" | "bold_campaign" | "minimal_showcase";

export type LandingSectionType =
  | "hero"
  | "product_info"
  | "gallery"
  | "features"
  | "offer"
  | "testimonials"
  | "faq"
  | "cta"
  | "order_form"
  | "custom_content";

export interface LandingSectionItem {
  title: string;
  description: string;
}

export interface LandingTestimonialItem {
  name: string;
  rating: number;
  comment: string;
  location?: string;
}

export interface LandingFaqItem {
  question: string;
  answer: string;
}

export interface LandingSection {
  id: string;
  type: LandingSectionType;
  enabled: boolean;
  title?: string;
  subtitle?: string;
  badge?: string;
  body?: string;
  image_url?: string;
  button_text?: string;
  highlight_text?: string;
  items?: LandingSectionItem[];
  testimonials?: LandingTestimonialItem[];
  faqs?: LandingFaqItem[];
}

export interface LandingSeoConfig {
  meta_title?: string;
  meta_description?: string;
  meta_keywords?: string;
  og_title?: string;
  og_description?: string;
  og_image?: string;
  canonical_url?: string;
}

export interface LandingTrackingConfig {
  enabled: boolean;
  pixel_id_override?: string;
  ga_measurement_id?: string;
  gtm_container_id?: string;
}

export interface LiveProductRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  short_description: string | null;
  price: number;
  compare_price: number | null;
  category_id: string | null;
  images: string[];
  color_variants: Array<{ name: string; hex: string; image?: string }>;
  sizes: string[];
  specifications: Record<string, string>;
  sku: string | null;
  in_stock: boolean;
  stock_quantity: number;
}

export interface LandingPageRecord {
  id: string;
  title: string;
  slug: string;
  product_id: string;
  template: LandingPageTemplate;
  status: LandingPageStatus;
  campaign_name: string;
  sections: LandingSection[];
  seo: LandingSeoConfig;
  tracking: LandingTrackingConfig;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  product?: LiveProductRecord | null;
  stats?: {
    views: number;
    orders: number;
    revenue: number;
    conversion_rate: number;
  };
}

export const SECTION_TYPE_META: Record<LandingSectionType, { label: string; description: string }> = {
  hero: {
    label: "Hero Banner",
    description: "Main headline, promotional badge, banner image, and CTA button.",
  },
  product_info: {
    label: "Product Overview & Pricing",
    description: "Synced product name, live price, discount, SKU, stock, and description.",
  },
  gallery: {
    label: "Product Image Gallery",
    description: "Interactive image gallery synced automatically from the product.",
  },
  features: {
    label: "Features & Specifications",
    description: "Bullet highlights plus live product specifications table.",
  },
  offer: {
    label: "Promotional Offer Block",
    description: "Eye-catching limited-time offer or bundle highlight banner.",
  },
  testimonials: {
    label: "Customer Reviews & Testimonials",
    description: "Social proof cards with ratings and verified-style quotes.",
  },
  faq: {
    label: "Frequently Asked Questions",
    description: "Expandable Q&A items answering common buyer objections.",
  },
  cta: {
    label: "Call-to-Action Strip",
    description: "Mid-page conversion banner jumping smoothly to the order form.",
  },
  order_form: {
    label: "Direct Order Form",
    description: "Connected directly to Prime Cart's centralized Order Management System.",
  },
  custom_content: {
    label: "Custom Text & Image",
    description: "Flexible story, comparison, or promotional content block.",
  },
};

export const TEMPLATE_OPTIONS: Array<{
  id: LandingPageTemplate;
  name: string;
  description: string;
  defaultSections: () => LandingSection[];
}> = [
  {
    id: "direct_conversion",
    name: "Direct Conversion",
    description: "Fast single-column sales funnel built for Facebook Ads and mobile buyers.",
    defaultSections: () => [
      {
        id: "sec-hero",
        type: "hero",
        enabled: true,
        badge: "Limited Time Campaign",
        title: "Upgrade Your Everyday Experience",
        subtitle: "Order directly today with fast nationwide delivery across Bangladesh.",
        button_text: "Order Now",
        image_url: "",
      },
      {
        id: "sec-offer",
        type: "offer",
        enabled: true,
        title: "Special Campaign Offer",
        subtitle: "Save big when you order directly from this page today.",
        highlight_text: "Fast Nationwide Delivery",
        button_text: "Claim Offer",
      },
      {
        id: "sec-product",
        type: "product_info",
        enabled: true,
        title: "Product Highlights",
      },
      {
        id: "sec-features",
        type: "features",
        enabled: true,
        title: "Why Customers Love It",
        items: [
          { title: "Premium Build Quality", description: "Carefully checked before dispatch for reliable daily use." },
          { title: "Fast Delivery", description: "Delivered inside Dhaka and nationwide through trusted couriers." },
          { title: "Direct Support", description: "Responsive customer care available through phone and live chat." },
        ],
      },
      {
        id: "sec-gallery",
        type: "gallery",
        enabled: true,
        title: "Closer Look",
      },
      {
        id: "sec-testimonials",
        type: "testimonials",
        enabled: true,
        title: "Customer Feedback",
        testimonials: [
          { name: "Rafiq Hasan", rating: 5, location: "Dhaka", comment: "Exceeded my expectations and arrived right on time." },
          { name: "Nusrat Jahan", rating: 5, location: "Chattogram", comment: "Very clean packaging and great quality for the price." },
        ],
      },
      {
        id: "sec-faq",
        type: "faq",
        enabled: true,
        title: "Frequently Asked Questions",
        faqs: [
          { question: "How long does delivery take?", answer: "Inside Dhaka usually takes 1–2 business days. Outside Dhaka takes 2–4 business days." },
          { question: "Can I order multiple units?", answer: "Yes, simply adjust the quantity inside the order form below." },
        ],
      },
      {
        id: "sec-order",
        type: "order_form",
        enabled: true,
        title: "Complete Your Order",
        subtitle: "Fill in your delivery details below — your order is confirmed immediately by our team.",
        button_text: "Place Order Now",
      },
    ],
  },
  {
    id: "bold_campaign",
    name: "Bold Campaign",
    description: "High-impact brand-colored promo hero with strong contrast and mid-page CTA.",
    defaultSections: () => [
      {
        id: "sec-hero",
        type: "hero",
        enabled: true,
        badge: "Flash Deal",
        title: "Most Popular Pick This Week",
        subtitle: "Stock is limited — reserve yours directly before the campaign ends.",
        button_text: "Reserve Yours",
        image_url: "",
      },
      {
        id: "sec-gallery",
        type: "gallery",
        enabled: true,
        title: "Product Showcase",
      },
      {
        id: "sec-product",
        type: "product_info",
        enabled: true,
        title: "About This Product",
      },
      {
        id: "sec-cta-mid",
        type: "cta",
        enabled: true,
        title: "Ready to Make It Yours?",
        subtitle: "Simple 30-second order form — nationwide courier tracking included.",
        button_text: "Jump to Order Form",
      },
      {
        id: "sec-features",
        type: "features",
        enabled: true,
        title: "Key Features & Specs",
        items: [
          { title: "Authentic Quality", description: "Sourced directly and inspected prior to shipment." },
          { title: "Smart Value", description: "Special campaign pricing applied automatically." },
          { title: "Tracked Shipping", description: "Receive live courier updates after dispatch." },
        ],
      },
      {
        id: "sec-testimonials",
        type: "testimonials",
        enabled: true,
        title: "Verified Buyer Stories",
        testimonials: [
          { name: "Tanvir Ahmed", rating: 5, location: "Sylhet", comment: "Fast delivery and exactly as pictured on the page." },
          { name: "Farhana Islam", rating: 5, location: "Rajshahi", comment: "Ordered two for my family — everyone loved them." },
        ],
      },
      {
        id: "sec-faq",
        type: "faq",
        enabled: true,
        title: "Got Questions?",
        faqs: [
          { question: "Is the price shown final?", answer: "Yes, total price including delivery zone charges updates clearly before you confirm." },
          { question: "How can I track my parcel?", answer: "Use your order number on our Track Order page anytime." },
        ],
      },
      {
        id: "sec-order",
        type: "order_form",
        enabled: true,
        title: "Order Now",
        subtitle: "Enter your name, phone, and address to place your order.",
        button_text: "Confirm Order",
      },
    ],
  },
  {
    id: "minimal_showcase",
    name: "Minimal Showcase",
    description: "Clean editorial product presentation ideal for premium gadgets & gifts.",
    defaultSections: () => [
      {
        id: "sec-hero",
        type: "hero",
        enabled: true,
        badge: "Featured Release",
        title: "Designed for Simplicity",
        subtitle: "A refined everyday essential crafted for performance and comfort.",
        button_text: "Shop Now",
        image_url: "",
      },
      {
        id: "sec-product",
        type: "product_info",
        enabled: true,
        title: "Specifications & Pricing",
      },
      {
        id: "sec-gallery",
        type: "gallery",
        enabled: true,
        title: "Gallery",
      },
      {
        id: "sec-custom",
        type: "custom_content",
        enabled: true,
        title: "Crafted for Modern Living",
        body: "Share your product story, real-world use cases, or comparison details here to help customers buy with confidence.",
        image_url: "",
      },
      {
        id: "sec-features",
        type: "features",
        enabled: true,
        title: "Details & Highlights",
        items: [
          { title: "Thoughtful Design", description: "Clean aesthetics built for everyday durability." },
          { title: "Ready to Gift", description: "Arrives neatly packed and protected." },
        ],
      },
      {
        id: "sec-faq",
        type: "faq",
        enabled: true,
        title: "FAQ",
        faqs: [
          { question: "What is included in the box?", answer: "Check the specifications section above for exact product details." },
        ],
      },
      {
        id: "sec-order",
        type: "order_form",
        enabled: true,
        title: "Place Your Order",
        subtitle: "Quick checkout directly on this page.",
        button_text: "Order Now",
      },
    ],
  },
];

export function createDefaultSection(type: LandingSectionType): LandingSection {
  const id = `sec-${type}-${Math.random().toString(36).slice(2, 7)}`;
  switch (type) {
    case "hero":
      return { id, type, enabled: true, badge: "Special Offer", title: "Featured Product Offer", subtitle: "Order today with fast delivery.", button_text: "Order Now", image_url: "" };
    case "product_info":
      return { id, type, enabled: true, title: "Product Details & Pricing" };
    case "gallery":
      return { id, type, enabled: true, title: "Product Gallery" };
    case "features":
      return { id, type, enabled: true, title: "Key Features", items: [{ title: "Premium Quality", description: "Inspected before dispatch." }] };
    case "offer":
      return { id, type, enabled: true, title: "Limited Campaign Offer", subtitle: "Special promotional pricing available now.", highlight_text: "Fast Delivery", button_text: "Order Now" };
    case "testimonials":
      return { id, type, enabled: true, title: "Customer Reviews", testimonials: [{ name: "Satisfied Customer", rating: 5, comment: "Great quality and fast shipping." }] };
    case "faq":
      return { id, type, enabled: true, title: "Frequently Asked Questions", faqs: [{ question: "How long does delivery take?", answer: "1–4 business days depending on your location." }] };
    case "cta":
      return { id, type, enabled: true, title: "Order Yours Today", subtitle: "Fast confirmation and courier tracking included.", button_text: "Order Now" };
    case "order_form":
      return { id, type, enabled: true, title: "Complete Your Order", subtitle: "Enter your delivery information below.", button_text: "Place Order" };
    case "custom_content":
      return { id, type, enabled: true, title: "More About This Product", body: "Add custom promotional details or product story here.", image_url: "" };
  }
}

export function slugifyLanding(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function isSafeMediaUrl(raw?: string | null): boolean {
  if (!raw) return false;
  const v = raw.trim();
  if (!v) return false;
  if (v.startsWith("/")) return true;
  if (v.startsWith("https://") || v.startsWith("http://")) return true;
  if (v.startsWith("data:image/")) return true;
  return false;
}
