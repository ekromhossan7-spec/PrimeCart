import { useEffect, useState } from "react";
import { Phone, Mail, MapPin, Clock } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";
import { api } from "@/lib/api";

const Contact = () => {
  const [info, setInfo] = useState({
    title: "Contact Us",
    subtitle: "Reach our support team anytime for product questions or order updates.",
    phone: "+880 1700-000000",
    email: "support@primecart.com",
    address: "Dhaka, Bangladesh",
    hours: "Saturday – Thursday, 10:00 AM – 8:00 PM",
  });

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=contact_page_settings")
      .then((res) => {
        if (res.contact_page_settings) setInfo((p) => ({ ...p, ...res.contact_page_settings }));
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar /><Header />
      <main className="flex-1 container mx-auto px-4 py-14 max-w-4xl space-y-8">
        <div className="space-y-2">
          <h1 className="font-display font-bold text-3xl sm:text-4xl text-foreground">{info.title}</h1>
          <p className="text-muted-foreground">{info.subtitle}</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div className="border border-border rounded-xl p-6 bg-card flex gap-4">
            <Phone className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div><h3 className="font-semibold text-sm">Phone</h3><p className="text-sm text-muted-foreground mt-1">{info.phone}</p></div>
          </div>
          <div className="border border-border rounded-xl p-6 bg-card flex gap-4">
            <Mail className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div><h3 className="font-semibold text-sm">Email</h3><p className="text-sm text-muted-foreground mt-1">{info.email}</p></div>
          </div>
          <div className="border border-border rounded-xl p-6 bg-card flex gap-4">
            <MapPin className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div><h3 className="font-semibold text-sm">Address</h3><p className="text-sm text-muted-foreground mt-1">{info.address}</p></div>
          </div>
          <div className="border border-border rounded-xl p-6 bg-card flex gap-4">
            <Clock className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div><h3 className="font-semibold text-sm">Support Hours</h3><p className="text-sm text-muted-foreground mt-1">{info.hours}</p></div>
          </div>
        </div>
      </main>
      <Footer /><LiveChat />
    </div>
  );
};

export default Contact;
