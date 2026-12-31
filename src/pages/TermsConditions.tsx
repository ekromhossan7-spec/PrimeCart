import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";

const TermsConditions = () => (
  <div className="min-h-screen flex flex-col bg-transparent">
    <TopBar /><Header />
    <main className="flex-1 container mx-auto px-4 py-14 max-w-3xl space-y-6">
      <h1 className="font-display font-bold text-3xl text-foreground">Terms & Conditions</h1>
      <div className="space-y-5 text-sm leading-relaxed text-muted-foreground">
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">Orders & Confirmation</h2>
          <p>All orders submitted through the storefront are reviewed and confirmed by our team prior to courier dispatch.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">Product Availability</h2>
          <p>Catalog pricing and stock quantities may change without prior notice. If an item becomes unavailable after an order is placed, we will notify you directly.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">Replacements</h2>
          <p>For damaged or defective items, please review our Replacement Policy page for eligibility and contact steps.</p>
        </section>
      </div>
    </main>
    <Footer /><LiveChat />
  </div>
);

export default TermsConditions;
