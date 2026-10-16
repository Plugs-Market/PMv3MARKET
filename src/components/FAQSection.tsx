import { memo, useMemo } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { faqQuery } from "@/lib/publicQueries";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { parseBBCode } from "@/lib/bbcode";
import { Link } from "@/lib/router-compat";
import { FileText, Shield, Newspaper } from "lucide-react";
import SocialLinksWidget from "@/components/SocialLinksWidget";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";


interface FAQItem {
  id: string;
  question: string;
  answer: string;
}

const FaqAnswer = memo(({ text }: { text: string }) => {
  const html = useMemo(() => parseBBCode(text), [text]);
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
});

const FAQSection = ({ hideTitle = false }: { hideTitle?: boolean } = {}) => {
  const { isTelegram } = useTelegram();
  const { data: items } = useSuspenseQuery(faqQuery());
  const loading = false;

  return (
    <>
      <TelegramPageHeader title="Questions fréquentes" />
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
        {!isTelegram && !hideTitle && (
          <h2 className="font-display text-2xl font-bold neon-text mb-6">
            Questions fréquentes
          </h2>
        )}
      {loading && items.length === 0 ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-center py-12">Aucune question pour le moment</p>
      ) : (
        <Accordion type="single" collapsible className="space-y-3">
          {items.map((faq) => (
            <AccordionItem
              key={faq.id}
              value={faq.id}
              className="card-neon-border rounded-xl bg-card px-4"
            >
              <AccordionTrigger className="text-foreground text-sm font-medium hover:text-primary">
                {faq.question}
              </AccordionTrigger>
              <AccordionContent className="text-muted-foreground text-sm">
                <FaqAnswer text={faq.answer} />
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      )}

      <div className="mt-8">
        <SocialLinksWidget />
      </div>

      <div className="flex flex-col gap-2 mt-8">
        <Link
          to="/blog"
          className="flex items-center gap-2 px-4 py-3 rounded-xl bg-card card-neon-border text-sm text-muted-foreground hover:text-primary transition-colors"
        >
          <Newspaper size={16} />
          Forums & Blogs
        </Link>
        <Link
          to="/terms"
          className="flex items-center gap-2 px-4 py-3 rounded-xl bg-card card-neon-border text-sm text-muted-foreground hover:text-primary transition-colors"
        >
          <FileText size={16} />
          Termes et Conditions
        </Link>
        <Link
          to="/privacy"
          className="flex items-center gap-2 px-4 py-3 rounded-xl bg-card card-neon-border text-sm text-muted-foreground hover:text-primary transition-colors"
        >
          <Shield size={16} />
          Politique de Confidentialité
        </Link>
      </div>
      </div>
    </>
  );
};

export default FAQSection;
