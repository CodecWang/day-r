import { Tabs } from 'radix-ui';

export function SettingsTabList({
  labelledBy,
  tabs,
}: {
  labelledBy: string;
  tabs: { value: string; label: string }[];
}) {
  return (
    <Tabs.List aria-labelledby={labelledBy} className="flex max-w-full flex-wrap gap-x-2 border-b">
      {tabs.map(({ value, label }) => (
        <Tabs.Trigger
          key={value}
          value={value}
          className="min-h-11 min-w-0 flex-auto cursor-pointer border-b-2 border-transparent px-3 py-2 text-sm font-medium text-balance wrap-anywhere text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:border-foreground data-[state=active]:text-foreground motion-safe:transition-colors @md:flex-initial"
        >
          {label}
        </Tabs.Trigger>
      ))}
    </Tabs.List>
  );
}
