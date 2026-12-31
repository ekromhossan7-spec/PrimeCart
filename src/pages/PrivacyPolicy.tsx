import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";

const PrivacyPolicy = () => (
  <div className="min-h-screen flex flex-col bg-transparent">
    <TopBar /><Header />
    <main className="flex-1 container mx-auto px-4 py-14 max-w-3xl space-y-6">
      <h1 className="font-display font-bold text-3xl text-foreground">Privacy Policy</h1>
      <div className="space-y-5 text-sm leading-relaxed text-muted-foreground">
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">Information We Collect</h2>
          <p>We collect contact and delivery details that you submit when placing an order, registering an account, or starting a live chat conversation.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">How We Use Information</h2>
          <p>Your information is used strictly to confirm and deliver your orders, respond to support requests, and improve store performance.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">Data Protection</h2>
          <p>Account credentials are securely hashed and stored, and we never sell customer contact information to third parties.</p>
        </section>
      </div>
    </main>
    <Footer /><LiveChat />
  </div>
);

export default PrivacyPolicy;
