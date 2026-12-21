import { SRB_LOGO_SRC } from "@/lib/constants";
import { cn } from "@/lib/utils";

export function SrbLogo({
  className,
  alt = "SRB",
}: {
  className?: string;
  alt?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={SRB_LOGO_SRC}
      alt={alt}
      className={cn("object-contain", className)}
    />
  );
}
