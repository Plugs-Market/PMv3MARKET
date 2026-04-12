import FAQSection from "@/components/FAQSection";
import BottomNav from "@/components/BottomNav";

const InfosPage = () => {
  return (
    <div className="min-h-screen bg-background pb-24">
      <FAQSection />
      <BottomNav activeTab="faq" onTabChange={() => {}} />
    </div>
  );
};

export default InfosPage;
