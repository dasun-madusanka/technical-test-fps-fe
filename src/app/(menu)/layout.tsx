import MenuChrome from "@/app/components/ui/MenuChrome";

export default function MenuLayout({ children }: { children: React.ReactNode }) {
  return <MenuChrome>{children}</MenuChrome>;
}
