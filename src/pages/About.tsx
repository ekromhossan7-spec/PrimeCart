import { useEffect, useState } from "react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";
import { api } from "@/lib/api";

const About = () => {
  const [content, setContent] = useState({
    title: "About Prime Cart",
    subtitle: "Curated technology and everyday accessories chosen for durability and simplicity.",
    body: "We focus on sourcing reliable gadgets, audio gear, smartwatches, and charging essentials. Every order is checked before dispatch and supported directly by our team through live chat and phone.",
  });

  useEffect(() => {
    api<Record<string, any>>("/api/settings?keys=about_page_settings")
      .then((res) => {
        if (res.about_page_settings) setContent((p) => ({ ...p, ...res.about_page_settings }));
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar /><Header />
      <main className="flex-1 container mx-auto px-4 py-14 max-w-3xl space-y-6">
        <h1 className="font-display font-bold text-3xl sm:text-4xl text-foreground">{content.title}</h1>
        <p className="text-lg text-muted-foreground">{content.subtitle}</p>
        <div className="border-t border-border pt-6 text-foreground leading-relaxed whitespace-pre-line">{content.body}</div>
      </main>
      <Footer /><LiveChat />
    </div>
  );
};

export default About;
