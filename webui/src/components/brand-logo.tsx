import nextbridgeIcon from "@/assets/icons/nextbridge.svg";
import { cn } from "@/lib/utils";

export function BrandLogo({ className }: { className?: string }) {
  return (
    <img
      src={nextbridgeIcon}
      alt=""
      aria-hidden="true"
      className={cn("size-7 shrink-0 object-contain", className)}
    />
  );
}
