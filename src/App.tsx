import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CartProvider } from "@/contexts/CartContext";
import { AuthProvider } from "@/contexts/AuthContext";
import { WishlistProvider } from "@/contexts/WishlistContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { BrandProvider } from "@/contexts/BrandContext";
import PageTracker from "@/components/PageTracker";
import CookieConsentBanner from "@/components/CookieConsentBanner";

import Index from "./pages/Index";
import Shop from "./pages/Shop";
import About from "./pages/About";
import Contact from "./pages/Contact";
import Cart from "./pages/Cart";
import Checkout from "./pages/Checkout";
import OrderSuccess from "./pages/OrderSuccess";
import TrackOrder from "./pages/TrackOrder";
import ReturnPolicy from "./pages/ReturnPolicy";
import ShippingInfo from "./pages/ShippingInfo";
import FAQ from "./pages/FAQ";
import Login from "./pages/Login";
import Register from "./pages/Register";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Account from "./pages/Account";
import ProductDetail from "./pages/ProductDetail";
import Wishlist from "./pages/Wishlist";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import TermsConditions from "./pages/TermsConditions";
import MyReviews from "./pages/MyReviews";
import LandingPage from "./pages/LandingPage";
import NotFound from "./pages/NotFound";

import AdminLayout from "./components/admin/AdminLayout";
import AdminDashboard from "./pages/admin/Dashboard";
import AdminOrders from "./pages/admin/Orders";
import AdminProducts from "./pages/admin/Products";
import AdminCustomers from "./pages/admin/Customers";
import AdminReports from "./pages/admin/Reports";
import AdminSettings from "./pages/admin/Settings";
import AdminCoupons from "./pages/admin/Coupons";
import AdminShipping from "./pages/admin/Shipping";
import AdminDeliverySystems from "./pages/admin/DeliverySystems";
import AdminPages from "./pages/admin/Pages";
import AdminCategories from "./pages/admin/Categories";
import AdminIncompleteOrders from "./pages/admin/IncompleteOrders";
import AdminRecoveryAnalytics from "./pages/admin/RecoveryAnalytics";
import AdminLiveChat from "./pages/admin/LiveChat";
import AdminVisitorAnalytics from "./pages/admin/VisitorAnalytics";
import AdminRoles from "./pages/admin/Roles";
import AdminEmployees from "./pages/admin/Employees";
import AdminLandingPages from "./pages/admin/LandingPages";
import AdminLandingPageBuilder from "./pages/admin/LandingPageBuilder";
import AdminLandingPageAnalytics from "./pages/admin/LandingPageAnalytics";
import AdminTrackingSettings from "./pages/admin/TrackingSettings";
import AdminMenuManagement from "./pages/admin/MenuManagement";
import AdminStockManagement from "./pages/admin/StockManagement";
import AdminAuditLogs from "./pages/admin/AuditLogs";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <BrandProvider>
        <TooltipProvider>
        <AuthProvider>
          <CartProvider>
            <WishlistProvider>
              <Toaster />
              <Sonner />
              <BrowserRouter>
                <PageTracker />
                <CookieConsentBanner />
                <Routes>
                  <Route path="/" element={<Index />} />
                  <Route path="/shop" element={<Shop />} />
                  <Route path="/about" element={<About />} />
                  <Route path="/contact" element={<Contact />} />
                  <Route path="/cart" element={<Cart />} />
                  <Route path="/checkout" element={<Checkout />} />
                  <Route path="/order-success" element={<OrderSuccess />} />
                  <Route path="/track-order" element={<TrackOrder />} />
                  <Route path="/return-policy" element={<ReturnPolicy />} />
                  <Route path="/shipping-info" element={<ShippingInfo />} />
                  <Route path="/faq" element={<FAQ />} />
                  <Route path="/login" element={<Login />} />
                  <Route path="/register" element={<Register />} />
                  <Route path="/forgot-password" element={<ForgotPassword />} />
                  <Route path="/reset-password" element={<ResetPassword />} />
                  <Route path="/account" element={<Account />} />
                  <Route path="/product/:slug" element={<ProductDetail />} />
                  <Route path="/wishlist" element={<Wishlist />} />
                  <Route path="/my-reviews" element={<MyReviews />} />
                  <Route path="/privacy-policy" element={<PrivacyPolicy />} />
                  <Route path="/terms-conditions" element={<TermsConditions />} />
                  <Route path="/landing/:slug" element={<LandingPage />} />

                  <Route path="/admin" element={<AdminLayout />}>
                    <Route index element={<AdminDashboard />} />
                    <Route path="orders" element={<AdminOrders />} />
                    <Route path="products" element={<AdminProducts />} />
                    <Route path="customers" element={<AdminCustomers />} />
                    <Route path="reports" element={<AdminReports />} />
                    <Route path="settings" element={<AdminSettings />} />
                    <Route path="coupons" element={<AdminCoupons />} />
                    <Route path="shipping" element={<AdminShipping />} />
                    <Route path="delivery-systems" element={<AdminDeliverySystems />} />
                    <Route path="pages" element={<AdminPages />} />
                    <Route path="categories" element={<AdminCategories />} />
                    <Route path="incomplete-orders" element={<AdminIncompleteOrders />} />
                    <Route path="recovery-analytics" element={<AdminRecoveryAnalytics />} />
                    <Route path="live-chat" element={<AdminLiveChat />} />
                    <Route path="visitor-analytics" element={<AdminVisitorAnalytics />} />
                    <Route path="roles" element={<AdminRoles />} />
                    <Route path="employees" element={<AdminEmployees />} />
                    <Route path="landing-pages" element={<AdminLandingPages />} />
                    <Route path="landing-pages/:id" element={<AdminLandingPageBuilder />} />
                    <Route path="landing-analytics" element={<AdminLandingPageAnalytics />} />
                    <Route path="tracking-settings" element={<AdminTrackingSettings />} />
                    <Route path="menu-management" element={<AdminMenuManagement />} />
                    <Route path="stock-management" element={<AdminStockManagement />} />
                    <Route path="audit-logs" element={<AdminAuditLogs />} />
                  </Route>

                  <Route path="*" element={<NotFound />} />
                </Routes>
              </BrowserRouter>
            </WishlistProvider>
          </CartProvider>
        </AuthProvider>
      </TooltipProvider>
      </BrandProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
