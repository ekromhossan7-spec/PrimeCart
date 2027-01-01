import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import HeroBanner from "@/components/store/HeroBanner";
import CategorySlider from "@/components/store/CategorySlider";
import FeaturedProducts from "@/components/store/FeaturedProducts";
import TopSellingProducts from "@/components/store/TopSellingProducts";
import PromoBanners from "@/components/store/PromoBanners";
import AllProducts from "@/components/store/AllProducts";
import MoneyBackGuarantee from "@/components/store/MoneyBackGuarantee";
import WhyChooseUs from "@/components/store/WhyChooseUs";
import CustomerReviews from "@/components/store/CustomerReviews";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";

const Index = () => {
  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1">
        <HeroBanner />
        <CategorySlider />
        <TopSellingProducts />
        <FeaturedProducts />
        <PromoBanners />
        <AllProducts />
        <MoneyBackGuarantee />
        <WhyChooseUs />
        <CustomerReviews />
      </main>
      <Footer />
      <LiveChat />
    </div>
  );
};

export default Index;
