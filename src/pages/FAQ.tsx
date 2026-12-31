import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";

const FAQS = [
  { q: "How do I place an order?", a: "Browse our catalog, add your selected items to the cart, and submit your delivery details on the checkout page. You will immediately receive an order number." },
  { q: "How can I track my delivery?", a: "Visit the Track Order page and enter your order number or phone number to see the latest order and courier status." },
  { q: "How long does delivery take?", a: "Orders inside Dhaka usually arrive within 1–2 business days. Deliveries outside Dhaka generally take 2–4 business days." },
  { q: "How do I contact customer support?", a: "Click the Live Chat button in the corner of any page or visit our Contact page to reach our support team directly." },
  { q: "Can I update my order after submitting?", a: "Please contact our team through Live Chat or phone with your order number as soon as possible before dispatch." },
];

const FAQ = () => (
  <div className="min-h-screen flex flex-col bg-transparent">
    <TopBar /><Header />
    <main className="flex-1 container mx-auto px-4 py-14 max-w-3xl space-y-8">
      <div className="space-y-2">
        <h1 className="font-display font-bold text-3xl sm:text-4xl text-foreground">Frequently Asked Questions</h1>
        <p className="text-muted-foreground">Answers to common questions about ordering, delivery, and support.</p>
      </div>
      <Accordion type="single" collapsible className="space-y-3">
        {FAQS.map((f, i) => (
          <AccordionItem key={i} value={`item-${i}`} className="border border-border rounded-xl px-5 bg-card">
            <AccordionTrigger className="text-left font-medium">{f.q}</AccordionTrigger>
            <AccordionContent className="text-muted-foreground leading-relaxed">{f.a}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </main>
    <Footer /><LiveChat />
  </div>
);

export default FAQ;
