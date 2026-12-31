import { Link } from "react-router-dom";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import { Button } from "@/components/ui/button";

const NotFound = () => (
  <div className="min-h-screen flex flex-col bg-transparent">
    <TopBar /><Header />
    <main className="flex-1 container mx-auto px-4 py-24 text-center space-y-4">
      <h1 className="font-display font-bold text-5xl text-foreground tabular-nums">404</h1>
      <p className="text-muted-foreground">The page you are looking for could not be found.</p>
      <Button asChild><Link to="/">Back to Home</Link></Button>
    </main>
    <Footer />
  </div>
);

export default NotFound;
