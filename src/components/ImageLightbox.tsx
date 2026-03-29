import { X } from "lucide-react";

interface ImageLightboxProps {
  src: string;
  onClose: () => void;
}

const ImageLightbox = ({ src, onClose }: ImageLightboxProps) => (
  <div
    className="fixed inset-0 z-[100] flex items-center justify-center bg-background/90 backdrop-blur-sm"
    onClick={onClose}
  >
    <button
      onClick={onClose}
      className="absolute top-4 right-4 p-2 rounded-full bg-card/80 text-foreground hover:bg-card transition"
    >
      <X size={22} />
    </button>
    <img
      src={src}
      alt="Pièce jointe"
      className="max-w-[92vw] max-h-[85vh] rounded-xl object-contain border border-border shadow-lg"
      onClick={(e) => e.stopPropagation()}
    />
  </div>
);

export default ImageLightbox;
