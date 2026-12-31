import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Mail, Phone, MapPin } from "lucide-react";
import { api } from "@/lib/api";
import BrandMark from "@/components/BrandMark";

interface FooterSettings {
  store_name: string;
  description: string;
  email: string;
  phone: string;
  address: string;
  copyright: string;
}

const defaults: FooterSettings = {
  store_name: "Prime Cart",
  description: "Curated gadgets, audio gear, and smart everyday accessories with fast delivery and responsive customer care.",
  email: "support@primecart.com",
  phone: "+880 1700-000000",
  address: "Dhaka, Bangladesh",
  copyright: "Prime Cart. All rights reserved.",
};

const Footer = () => {
  const [info, setInfo] = useState<FooterSettings>(defaults);

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=footer_settings")
      .then((res) => {
        if (res.footer_settings) setInfo({ ...defaults, ...res.footer_settings });
      })
      .catch(() => {});
  }, []);

  return (
    <footer className="bg-primary text-primary-foreground mt-16 print:hidden">
      <div className="container mx-auto px-4 py-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">
        <div className="space-y-4">
          <Link to="/" className="inline-flex items-center bg-white rounded-xl px-3.5 py-2 shadow-sm group">
            <BrandMark size="sm" showTagline />
          </Link>
          <p className="text-sm text-white/90 leading-relaxed">{info.description}</p>
        </div>

        <div className="space-y-3.5">
          <h4 className="font-display font-semibold text-sm uppercase tracking-wider text-white">Quick Links</h4>
          <ul className="space-y-2.5 text-sm text-white/85">
            <li><Link to="/shop" className="hover:text-white hover:underline underline-offset-4 transition-colors">All Products</Link></li>
            <li><Link to="/track-order" className="hover:text-white hover:underline underline-offset-4 transition-colors">Track Order</Link></li>
            <li><Link to="/about" className="hover:text-white hover:underline underline-offset-4 transition-colors">About Us</Link></li>
            <li><Link to="/contact" className="hover:text-white hover:underline underline-offset-4 transition-colors">Contact Support</Link></li>
          </ul>
        </div>

        <div className="space-y-3.5">
          <h4 className="font-display font-semibold text-sm uppercase tracking-wider text-white">Customer Care</h4>
          <ul className="space-y-2.5 text-sm text-white/85">
            <li><Link to="/shipping-info" className="hover:text-white hover:underline underline-offset-4 transition-colors">Shipping Information</Link></li>
            <li><Link to="/return-policy" className="hover:text-white hover:underline underline-offset-4 transition-colors">Replacement Policy</Link></li>
            <li><Link to="/faq" className="hover:text-white hover:underline underline-offset-4 transition-colors">FAQ</Link></li>
            <li><Link to="/privacy-policy" className="hover:text-white hover:underline underline-offset-4 transition-colors">Privacy Policy</Link></li>
            <li><Link to="/terms-conditions" className="hover:text-white hover:underline underline-offset-4 transition-colors">Terms & Conditions</Link></li>
          </ul>
        </div>

        <div className="space-y-3.5">
          <h4 className="font-display font-semibold text-sm uppercase tracking-wider text-white">Contact</h4>
          <ul className="space-y-3 text-sm text-white/90">
            {info.phone && (
              <li className="flex items-center gap-2.5">
                <span className="h-8 w-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                  <Phone className="h-4 w-4 text-white" />
                </span>
                <span>{info.phone}</span>
              </li>
            )}
            {info.email && (
              <li className="flex items-center gap-2.5">
                <span className="h-8 w-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                  <Mail className="h-4 w-4 text-white" />
                </span>
                <span className="truncate">{info.email}</span>
              </li>
            )}
            {info.address && (
              <li className="flex items-start gap-2.5">
                <span className="h-8 w-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                  <MapPin className="h-4 w-4 text-white" />
                </span>
                <span className="pt-1">{info.address}</span>
              </li>
            )}
          </ul>
        </div>
      </div>

      <div className="border-t border-white/20 py-5 text-center text-xs text-white/85">
        <div className="container mx-auto px-4">
          © {new Date().getFullYear()} {info.copyright}
        </div>
      </div>
    </footer>
  );
};

export default Footer;
