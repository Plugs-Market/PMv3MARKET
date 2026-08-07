import { useNavigate } from "@/lib/router-compat";
import FAQSection from "@/components/FAQSection";
import BottomNav from "@/components/BottomNav";
import ScrollToTopButton from "@/components/ScrollToTopButton";

const InfosPage = () => {
  const navigate = useNavigate();

  const handleTabChange = (tab: string) => {
    if (tab === "menu" || tab === "reviews" || tab === "contact") {
      navigate(tab === "menu" ? "/" : `/?tab=${tab}`);
    }
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      <FAQSection />
      <ScrollToTopButton />
      <BottomNav activeTab="faq" onTabChange={handleTabChange} />
    </div>
  );
};

export default InfosPage;
