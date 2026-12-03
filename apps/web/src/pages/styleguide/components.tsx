import { formatPercent } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  AreaAtmosphere,
  AreaSeal,
  Avatar,
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DrawerContent,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  InboxIllustration,
  Input,
  Kbd,
  Label,
  PageHeader,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Progress,
  ProgressRing,
  RadioGroup,
  RadioGroupItem,
  ScrollArea,
  Select,
  Separator,
  Skeleton,
  Slider,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  ThemeToggle,
  Tooltip,
  cn,
  useDensity,
  useToast,
  type AreaId,
} from '@cupula/ui';
import {
  Copy,
  Ellipsis,
  NotebookPen,
  Pencil,
  Plus,
  RefreshCw,
  Rows3,
  Rows4,
  Star,
  Trash2,
} from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { AREAS } from '../../areas.ts';
import { useShell } from '../../shell/app-shell.tsx';
import { Demo, Section } from './kit.tsx';

export function ButtonsSection() {
  const t = useT();
  return (
    <Section id="botoes" title={t('styleguide.sections.buttons')}>
      <Demo title={t('styleguide.buttons.variants')}>
        <Button>{t('styleguide.buttons.primary')}</Button>
        <Button variant="secondary">{t('styleguide.buttons.secondary')}</Button>
        <Button variant="ghost">{t('styleguide.buttons.ghost')}</Button>
        <Button variant="danger">{t('styleguide.buttons.danger')}</Button>
      </Demo>
      <Demo title={t('styleguide.buttons.sizes')}>
        <Button size="sm">{t('styleguide.buttons.small')}</Button>
        <Button size="md">{t('styleguide.buttons.medium')}</Button>
        <Button size="lg">{t('styleguide.buttons.large')}</Button>
      </Demo>
      <Demo title={t('styleguide.buttons.states')}>
        <Button iconStart={<Plus aria-hidden="true" />}>{t('styleguide.buttons.withIcon')}</Button>
        <Button loading>{t('styleguide.buttons.loading')}</Button>
        <Button variant="secondary" loading>
          {t('styleguide.buttons.loading')}
        </Button>
        <Button disabled>{t('styleguide.buttons.disabled')}</Button>
        <Button variant="secondary" disabled>
          {t('styleguide.buttons.disabled')}
        </Button>
        <Button asChild variant="secondary">
          <Link to="/">{t('styleguide.buttons.asLink')}</Link>
        </Button>
      </Demo>
      <Demo title={t('styleguide.buttons.iconButtons')}>
        <IconButton label={t('styleguide.buttons.favorite')} size="sm">
          <Star aria-hidden="true" />
        </IconButton>
        <IconButton label={t('styleguide.buttons.favorite')}>
          <Star aria-hidden="true" />
        </IconButton>
        <IconButton label={t('common.edit')} variant="secondary">
          <Pencil aria-hidden="true" />
        </IconButton>
        <IconButton label={t('styleguide.buttons.withIcon')} variant="primary" size="lg">
          <Plus aria-hidden="true" />
        </IconButton>
        <IconButton label={t('common.delete')} variant="danger">
          <Trash2 aria-hidden="true" />
        </IconButton>
        <IconButton label={t('common.loading')} variant="secondary" loading />
        <IconButton label={t('styleguide.buttons.more')} disabled>
          <Ellipsis aria-hidden="true" />
        </IconButton>
      </Demo>
    </Section>
  );
}

export function FieldsSection() {
  const t = useT();
  const looseId = useId();
  return (
    <Section id="campos" title={t('styleguide.sections.fields')}>
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        <Field label={t('styleguide.fields.name')} help={t('styleguide.fields.nameHelp')} required>
          <Input placeholder={t('styleguide.fields.namePlaceholder')} autoComplete="off" />
        </Field>
        <Field label={t('styleguide.fields.email')} error={t('styleguide.fields.emailError')}>
          <Input type="email" defaultValue={t('styleguide.fields.emailValue')} autoComplete="off" />
        </Field>
        <Field label={t('styleguide.fields.notes')} hint={t('common.optional')}>
          <Textarea placeholder={t('styleguide.fields.notesPlaceholder')} />
        </Field>
        <div className="grid content-start gap-6">
          <Field label={t('styleguide.fields.area')} help={t('styleguide.fields.areaHelp')}>
            <Select defaultValue="notes">
              {AREAS.map((area) => (
                <option key={area.id} value={area.id}>
                  {t(area.labelKey)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('styleguide.fields.disabled')}>
            <Input disabled defaultValue={t('styleguide.fields.disabledValue')} />
          </Field>
        </div>
        <Field label={t('styleguide.fields.readOnly')}>
          <Input readOnly defaultValue={t('styleguide.fields.readOnlyValue')} />
        </Field>
        <div className="grid content-start gap-1.5">
          <Label htmlFor={looseId} size="sm">
            {t('styleguide.fields.looseLabel')}
          </Label>
          <div className="flex flex-wrap items-center gap-3">
            <Input id={looseId} size="sm" className="w-40" autoComplete="off" />
            <Input
              size="lg"
              className="w-48"
              aria-label={t('styleguide.buttons.large')}
              placeholder={t('styleguide.buttons.large')}
            />
          </div>
        </div>
      </div>
    </Section>
  );
}

export function ChoicesSection() {
  const t = useT();
  const ids = {
    a: useId(),
    b: useId(),
    c: useId(),
    d: useId(),
    e: useId(),
    f: useId(),
    g: useId(),
  };
  const radioIds = { sunday: useId(), monday: useId(), saturday: useId() };
  const [water, setWater] = useState([2000]);
  const [range, setRange] = useState([9, 18]);
  const row = 'flex items-center gap-3 text-md text-ink';
  return (
    <Section id="selecao" title={t('styleguide.sections.choices')}>
      <div className="grid gap-x-8 gap-y-8 md:grid-cols-2">
        <div className="grid content-start gap-3">
          <div className={row}>
            <Checkbox id={ids.a} />
            <Label htmlFor={ids.a}>{t('styleguide.choices.checkbox')}</Label>
          </div>
          <div className={row}>
            <Checkbox id={ids.b} defaultChecked />
            <Label htmlFor={ids.b}>{t('styleguide.choices.checkboxChecked')}</Label>
          </div>
          <div className={row}>
            <Checkbox id={ids.c} checked="indeterminate" />
            <Label htmlFor={ids.c}>{t('styleguide.choices.checkboxMixed')}</Label>
          </div>
          <div className={row}>
            <Checkbox id={ids.d} disabled />
            <Label htmlFor={ids.d} className="text-ink-3">
              {t('styleguide.choices.checkboxDisabled')}
            </Label>
          </div>
        </div>
        <div className="grid content-start gap-3">
          <div className={row}>
            <Switch id={ids.e} />
            <Label htmlFor={ids.e}>{t('styleguide.choices.switch')}</Label>
          </div>
          <div className={row}>
            <Switch id={ids.f} defaultChecked />
            <Label htmlFor={ids.f}>{t('styleguide.choices.switchOn')}</Label>
          </div>
          <div className={row}>
            <Switch id={ids.g} disabled size="sm" />
            <Label htmlFor={ids.g} className="text-ink-3">
              {t('styleguide.choices.switchDisabled')}
            </Label>
          </div>
        </div>
        <fieldset className="grid content-start gap-3">
          <legend className="mb-3 text-md font-medium text-ink">
            {t('styleguide.choices.radioLegend')}
          </legend>
          <RadioGroup defaultValue="monday" aria-label={t('styleguide.choices.radioLegend')}>
            <div className={row}>
              <RadioGroupItem id={radioIds.sunday} value="sunday" />
              <Label htmlFor={radioIds.sunday}>{t('styleguide.choices.radioSunday')}</Label>
            </div>
            <div className={row}>
              <RadioGroupItem id={radioIds.monday} value="monday" />
              <Label htmlFor={radioIds.monday}>{t('styleguide.choices.radioMonday')}</Label>
            </div>
            <div className={row}>
              <RadioGroupItem id={radioIds.saturday} value="saturday" disabled />
              <Label htmlFor={radioIds.saturday} className="text-ink-3">
                {t('styleguide.choices.radioSaturday')}
              </Label>
            </div>
          </RadioGroup>
        </fieldset>
        <div className="grid content-start gap-6">
          <div className="grid gap-2">
            <div className="flex items-baseline justify-between text-md">
              <span className="font-medium text-ink">{t('styleguide.choices.slider')}</span>
              <span className="text-ink-2 tabular-nums">
                {t('styleguide.choices.sliderValue', { value: water[0] ?? 0 })}
              </span>
            </div>
            <Slider
              value={water}
              onValueChange={setWater}
              min={500}
              max={4000}
              step={250}
              thumbLabels={[t('styleguide.choices.slider')]}
            />
          </div>
          <div className="grid gap-2">
            <div className="flex items-baseline justify-between text-md">
              <span className="font-medium text-ink">{t('styleguide.choices.range')}</span>
              <span className="text-ink-2 tabular-nums">
                {t('styleguide.choices.rangeValue', { start: range[0] ?? 0, end: range[1] ?? 0 })}
              </span>
            </div>
            <Slider
              value={range}
              onValueChange={setRange}
              min={0}
              max={24}
              step={1}
              minStepsBetweenThumbs={1}
              thumbLabels={[t('styleguide.choices.rangeStart'), t('styleguide.choices.rangeEnd')]}
            />
            <Slider
              defaultValue={[40]}
              disabled
              size="sm"
              thumbLabels={[t('styleguide.choices.checkboxDisabled')]}
            />
          </div>
        </div>
      </div>
    </Section>
  );
}

export function CardsSection() {
  const t = useT();
  return (
    <Section id="cartoes" title={t('styleguide.sections.cards')}>
      <div className="grid gap-stack sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>{t('styleguide.cards.surface')}</CardTitle>
          </CardHeader>
          <CardDescription>{t('styleguide.cards.surfaceText')}</CardDescription>
        </Card>
        <Card variant="raised">
          <CardHeader>
            <CardTitle>{t('styleguide.cards.raised')}</CardTitle>
          </CardHeader>
          <CardDescription>{t('styleguide.cards.raisedText')}</CardDescription>
        </Card>
        <Card variant="outline">
          <CardHeader>
            <CardTitle>{t('styleguide.cards.outline')}</CardTitle>
          </CardHeader>
          <CardDescription>{t('styleguide.cards.outlineText')}</CardDescription>
        </Card>
        <Card interactive>
          <CardHeader>
            <CardTitle>{t('styleguide.cards.interactive')}</CardTitle>
          </CardHeader>
          <CardDescription>{t('styleguide.cards.interactiveText')}</CardDescription>
        </Card>
        <Card className="grid gap-3 sm:col-span-2">
          <CardTitle>{t('styleguide.cards.surface')}</CardTitle>
          <Card variant="inset">
            <CardTitle className="text-base">{t('styleguide.cards.inset')}</CardTitle>
            <CardDescription>{t('styleguide.cards.insetText')}</CardDescription>
          </Card>
        </Card>
      </div>
    </Section>
  );
}

export function BadgesSection() {
  const t = useT();
  return (
    <Section id="selos" title={t('styleguide.sections.badges')}>
      <Demo>
        <Badge>{t('styleguide.badges.neutral')}</Badge>
        <Badge tone="action">{t('styleguide.badges.action')}</Badge>
        <Badge tone="success">{t('styleguide.badges.success')}</Badge>
        <Badge tone="warning">{t('styleguide.badges.warning')}</Badge>
        <Badge tone="danger">{t('styleguide.badges.danger')}</Badge>
        <Badge tone="info">{t('styleguide.badges.info')}</Badge>
        <Badge tone="outline">{t('styleguide.badges.outline')}</Badge>
      </Demo>
      <Demo>
        {AREAS.map((area) => (
          <Badge key={area.id} tone="area" shape="pill" size="sm" data-area={area.id}>
            {t(area.labelKey)}
          </Badge>
        ))}
      </Demo>
      <Demo>
        <Avatar name={t('styleguide.badges.avatarOne')} size="sm" data-area="people" />
        <Avatar name={t('styleguide.badges.avatarOne')} data-area="people" />
        <Avatar name={t('styleguide.badges.avatarTwo')} size="lg" data-area="travel" />
        <Avatar name={t('styleguide.badges.avatarThree')} size="xl" data-area="dreams" />
        <Separator orientation="vertical" className="h-10" />
        <span className="flex items-center gap-2 text-md text-ink-2">
          {t('styleguide.badges.shortcutSearch')}
          <Kbd>{t('nav.searchShortcut')}</Kbd>
        </span>
        <span className="flex items-center gap-2 text-md text-ink-2">
          {t('styleguide.badges.shortcutClose')}
          <Kbd size="md">{t('common.escapeKey')}</Kbd>
        </span>
      </Demo>
    </Section>
  );
}

export function OverlaysSection() {
  const t = useT();
  const [favorite, setFavorite] = useState(true);
  const [sort, setSort] = useState('recent');
  return (
    <Section id="sobreposicoes" title={t('styleguide.sections.overlays')}>
      <Demo>
        <Tooltip content={t('styleguide.overlays.tooltip')}>
          <Button variant="secondary">{t('styleguide.overlays.tooltipTrigger')}</Button>
        </Tooltip>

        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary">{t('styleguide.overlays.dialogTrigger')}</Button>
          </DialogTrigger>
          <DialogContent closeLabel={t('common.close')}>
            <DialogHeader>
              <DialogTitle>{t('styleguide.overlays.dialogTitle')}</DialogTitle>
              <DialogDescription>{t('styleguide.overlays.dialogDescription')}</DialogDescription>
            </DialogHeader>
            <Field label={t('styleguide.overlays.dialogField')}>
              <Input defaultValue={t('styleguide.overlays.dialogValue')} autoComplete="off" />
            </Field>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">{t('common.cancel')}</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button>{t('common.save')}</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="secondary">{t('styleguide.overlays.alertTrigger')}</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <div className="grid gap-1.5">
              <AlertDialogTitle>{t('styleguide.overlays.alertTitle')}</AlertDialogTitle>
              <AlertDialogDescription>
                {t('styleguide.overlays.alertDescription')}
              </AlertDialogDescription>
            </div>
            <DialogFooter>
              <AlertDialogCancel asChild>
                <Button variant="secondary">{t('common.cancel')}</Button>
              </AlertDialogCancel>
              <AlertDialogAction asChild>
                <Button variant="danger">{t('styleguide.overlays.alertConfirm')}</Button>
              </AlertDialogAction>
            </DialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary">{t('styleguide.overlays.menuTrigger')}</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>{t('styleguide.overlays.menuLabel')}</DropdownMenuLabel>
            <DropdownMenuItem>
              <Pencil aria-hidden="true" />
              {t('styleguide.overlays.menuRename')}
            </DropdownMenuItem>
            <DropdownMenuItem disabled>
              <Copy aria-hidden="true" />
              {t('styleguide.overlays.menuDuplicate')}
            </DropdownMenuItem>
            <DropdownMenuCheckboxItem checked={favorite} onCheckedChange={setFavorite}>
              {t('styleguide.overlays.menuFavorite')}
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t('styleguide.overlays.menuSort')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
              <DropdownMenuRadioItem value="recent">
                {t('styleguide.overlays.menuSortRecent')}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="name">
                {t('styleguide.overlays.menuSortName')}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem tone="danger">
              <Trash2 aria-hidden="true" />
              {t('styleguide.overlays.menuDelete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="secondary">{t('styleguide.overlays.popoverTrigger')}</Button>
          </PopoverTrigger>
          <PopoverContent align="start">
            <p className="font-display text-lg font-medium text-ink">
              {t('styleguide.overlays.popoverTitle')}
            </p>
            <p className="mt-1 text-sm text-ink-2">{t('styleguide.overlays.popoverText')}</p>
          </PopoverContent>
        </Popover>

        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary">{t('styleguide.overlays.drawerTrigger')}</Button>
          </DialogTrigger>
          <DrawerContent title={t('styleguide.overlays.drawerTitle')}>
            <div className="grid gap-3 p-5">
              <p className="font-display text-xl font-medium text-ink">
                {t('styleguide.overlays.drawerTitle')}
              </p>
              <p className="text-md text-ink-2">{t('styleguide.overlays.drawerText')}</p>
              <DialogClose asChild>
                <Button variant="secondary" className="justify-self-start">
                  {t('common.close')}
                </Button>
              </DialogClose>
            </div>
          </DrawerContent>
        </Dialog>
      </Demo>
    </Section>
  );
}

export function TabsSection() {
  const t = useT();
  const panels = (
    <>
      <TabsContent value="day" className="text-md text-ink-2">
        {t('styleguide.tabs.dayText')}
      </TabsContent>
      <TabsContent value="week" className="text-md text-ink-2">
        {t('styleguide.tabs.weekText')}
      </TabsContent>
      <TabsContent value="month" className="text-md text-ink-2">
        {t('styleguide.tabs.monthText')}
      </TabsContent>
    </>
  );
  const triggers = (
    <>
      <TabsTrigger value="day">{t('styleguide.tabs.day')}</TabsTrigger>
      <TabsTrigger value="week">{t('styleguide.tabs.week')}</TabsTrigger>
      <TabsTrigger value="month">{t('styleguide.tabs.month')}</TabsTrigger>
      <TabsTrigger value="year" disabled>
        {t('styleguide.tabs.disabled')}
      </TabsTrigger>
    </>
  );
  return (
    <Section id="abas" title={t('styleguide.sections.tabs')}>
      <div className="grid gap-8 md:grid-cols-2">
        <Tabs defaultValue="week">
          <TabsList aria-label={t('styleguide.tabs.underline')}>{triggers}</TabsList>
          {panels}
        </Tabs>
        <Tabs defaultValue="day" look="pill">
          <TabsList aria-label={t('styleguide.tabs.pill')}>{triggers}</TabsList>
          {panels}
        </Tabs>
      </div>
    </Section>
  );
}

export function ToastsSection() {
  const t = useT();
  const { toast } = useToast();
  return (
    <Section id="avisos" title={t('styleguide.sections.toasts')}>
      <Demo>
        <Button
          variant="secondary"
          onClick={() => {
            toast({ title: t('styleguide.toasts.neutralTitle') });
          }}
        >
          {t('styleguide.toasts.neutral')}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            toast({
              tone: 'success',
              title: t('styleguide.toasts.successTitle'),
              description: t('styleguide.toasts.successDescription'),
            });
          }}
        >
          {t('styleguide.toasts.success')}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            toast({
              tone: 'warning',
              title: t('styleguide.toasts.warningTitle'),
              description: t('styleguide.toasts.warningDescription'),
            });
          }}
        >
          {t('styleguide.toasts.warning')}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            toast({
              tone: 'danger',
              title: t('styleguide.toasts.dangerTitle'),
              description: t('styleguide.toasts.dangerDescription'),
            });
          }}
        >
          {t('styleguide.toasts.danger')}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            toast({ tone: 'info', title: t('styleguide.toasts.infoTitle') });
          }}
        >
          {t('styleguide.toasts.info')}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            toast({
              title: t('styleguide.toasts.actionTitle'),
              duration: 8000,
              action: {
                label: t('styleguide.toasts.actionLabel'),
                altText: t('styleguide.toasts.actionAlt'),
                onClick: () => undefined,
              },
            });
          }}
        >
          {t('styleguide.toasts.action')}
        </Button>
      </Demo>
    </Section>
  );
}

export function ProgressSection() {
  const t = useT();
  const row = 'grid gap-1.5';
  const caption = 'flex items-baseline justify-between text-md';
  return (
    <Section id="progresso" title={t('styleguide.sections.progress')}>
      <div className="grid gap-8 md:grid-cols-2">
        <div className="grid content-start gap-4">
          <h3 className="text-sm font-medium text-ink-3">{t('styleguide.progress.bars')}</h3>
          <div className={row}>
            <div className={caption}>
              <span className="text-ink">{t('styleguide.progress.reading')}</span>
              <span className="text-ink-2 tabular-nums">{formatPercent(0.71)}</span>
            </div>
            <Progress value={71} label={t('styleguide.progress.reading')} />
          </div>
          <div className={row} data-area="finance">
            <div className={caption}>
              <span className="text-ink">{t('styleguide.progress.savings')}</span>
              <span className="text-ink-2 tabular-nums">{formatPercent(0.61)}</span>
            </div>
            <Progress value={61} tone="area" size="lg" label={t('styleguide.progress.savings')} />
          </div>
          <div className={row}>
            <div className={caption}>
              <span className="text-ink">{t('styleguide.progress.overdue')}</span>
              <span className="text-ink-2 tabular-nums">{formatPercent(0.94)}</span>
            </div>
            <Progress value={94} tone="danger" size="sm" label={t('styleguide.progress.overdue')} />
          </div>
          <div className={row}>
            <span className="text-md text-ink">{t('styleguide.progress.indeterminate')}</span>
            <Progress value={null} label={t('styleguide.progress.indeterminate')} />
          </div>
        </div>
        <div className="grid content-start gap-4">
          <h3 className="text-sm font-medium text-ink-3">{t('styleguide.progress.rings')}</h3>
          <div className="flex flex-wrap items-center gap-5">
            <ProgressRing value={25} size="sm" label={t('styleguide.progress.water')} />
            <ProgressRing value={71} label={t('styleguide.progress.reading')}>
              {formatPercent(0.71)}
            </ProgressRing>
            <ProgressRing
              value={61}
              size="lg"
              tone="area"
              data-area="finance"
              label={t('styleguide.progress.savings')}
            >
              {formatPercent(0.61)}
            </ProgressRing>
            <ProgressRing
              value={56}
              size="lg"
              tone="area"
              data-area="goals"
              label={t('styleguide.progress.water')}
            >
              {formatPercent(0.56)}
            </ProgressRing>
            <ProgressRing value={94} tone="warning" label={t('styleguide.progress.overdue')}>
              {formatPercent(0.94)}
            </ProgressRing>
          </div>
        </div>
      </div>
    </Section>
  );
}

export function LoadingSection() {
  const t = useT();
  return (
    <Section id="carregando" title={t('styleguide.sections.loading')}>
      <div className="grid items-start gap-8 md:grid-cols-2">
        <Demo title={t('styleguide.loading.spinner')}>
          <Spinner size="sm" label={t('common.loading')} />
          <Spinner label={t('common.loading')} tone="action" />
          <Spinner size="lg" label={t('common.loading')} tone="muted" />
        </Demo>
        <div className="grid gap-3">
          <h3 className="text-sm font-medium text-ink-3">{t('styleguide.loading.skeleton')}</h3>
          <Card
            role="status"
            aria-busy="true"
            aria-label={t('styleguide.loading.region')}
            className="grid gap-4"
          >
            <div className="flex items-center gap-3">
              <Skeleton shape="circle" className="size-10" />
              <div className="grid flex-1 gap-2">
                <Skeleton className="w-2/5" />
                <Skeleton className="w-1/4 text-xs" />
              </div>
            </div>
            <Skeleton shape="block" className="h-20" />
            <div className="grid gap-2">
              <Skeleton />
              <Skeleton className="w-4/5" />
            </div>
          </Card>
        </div>
      </div>
    </Section>
  );
}

export function StatesSection() {
  const t = useT();
  return (
    <Section id="estados" title={t('styleguide.sections.states')}>
      <div className="grid gap-stack lg:grid-cols-3">
        <Card data-area="notes">
          <EmptyState
            title={t('styleguide.states.emptyTitle')}
            description={t('styleguide.states.emptyDescription')}
            action={
              <Button iconStart={<NotebookPen aria-hidden="true" />}>
                {t('styleguide.states.emptyAction')}
              </Button>
            }
          />
        </Card>
        <Card data-area="calendar">
          <EmptyState
            illustration={<InboxIllustration className="illustration" />}
            title={t('styleguide.states.inboxTitle')}
            description={t('styleguide.states.inboxDescription')}
          />
        </Card>
        <Card>
          <ErrorState
            title={t('styleguide.states.errorTitle')}
            description={t('styleguide.states.errorDescription')}
            details={t('styleguide.states.errorDetails')}
            action={
              <Button variant="secondary" iconStart={<RefreshCw aria-hidden="true" />}>
                {t('common.retry')}
              </Button>
            }
          />
        </Card>
        <Card variant="outline" data-area="travel" className="lg:col-span-3">
          <EmptyState
            size="sm"
            title={t('styleguide.states.small')}
            description={t('styleguide.states.smallDescription')}
          />
        </Card>
      </div>
    </Section>
  );
}

export function PageHeaderSection() {
  const t = useT();
  return (
    <Section id="cabecalho" title={t('styleguide.sections.pageHeader')}>
      <Card data-area="notes" padding="lg" className="grid gap-8">
        <PageHeader
          spacing="md"
          className="mb-0"
          title={t('styleguide.pageHeader.title')}
          description={t('styleguide.pageHeader.description')}
          icon={<NotebookPen aria-hidden="true" />}
          actions={
            <Button iconStart={<Plus aria-hidden="true" />}>
              {t('styleguide.pageHeader.action')}
            </Button>
          }
        />
        <Separator />
        <PageHeader
          scale="editorial"
          className="mb-0"
          title={t('styleguide.pageHeader.editorial')}
          description={t('styleguide.type.italic')}
        />
      </Card>
    </Section>
  );
}

export function AtmosphereSection() {
  const t = useT();
  const [area, setArea] = useState<AreaId>('calendar');
  return (
    <Section
      id="atmosfera"
      title={t('styleguide.sections.atmosphere')}
      intro={t('styleguide.atmosphere.intro')}
    >
      <div
        role="group"
        aria-label={t('styleguide.atmosphere.pick')}
        className="flex flex-wrap gap-2"
      >
        {AREAS.map((item) => {
          const Icon = item.icon;
          const active = item.id === area;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              aria-label={t(item.labelKey)}
              title={t(item.labelKey)}
              onClick={() => {
                setArea(item.id);
              }}
              className={cn(
                'rounded-md border p-1 transition-[border-color,background-color] duration-(--dur-1) ease-soft',
                active ? 'border-control bg-surface shadow-card' : 'border-transparent',
              )}
            >
              <AreaSeal area={item.id}>
                <Icon aria-hidden="true" />
              </AreaSeal>
            </button>
          );
        })}
      </div>
      <div
        data-area={area}
        className="relative isolate overflow-hidden rounded-xl border border-line bg-paper p-8"
      >
        <AreaAtmosphere area={area} reach="short" />
        <div className="grid max-w-[52ch] gap-2 pb-16">
          <p className="font-display text-3xl font-light text-ink">
            {t(AREAS.find((item) => item.id === area)?.labelKey ?? 'nav.areas.home')}
          </p>
          <p className="text-base text-ink">{t('styleguide.atmosphere.sample')}</p>
          <p className="text-md text-ink-2">{t('styleguide.atmosphere.secondary')}</p>
          <p className="text-sm text-ink-3">{t('styleguide.atmosphere.tertiary')}</p>
        </div>
      </div>
    </Section>
  );
}

export function PreferencesSection() {
  const t = useT();
  const { density, setDensity } = useDensity();
  const { openPalette } = useShell();
  const densityId = useId();
  return (
    <Section
      id="preferencias"
      title={t('styleguide.sections.preferences')}
      intro={t('styleguide.preferences.intro')}
    >
      <Demo className="gap-6">
        <div className="flex items-center gap-3">
          <span className="text-md font-medium text-ink">{t('theme.label')}</span>
          <ThemeToggle
            labels={{
              group: t('theme.label'),
              light: t('theme.light'),
              system: t('theme.system'),
              dark: t('theme.dark'),
            }}
          />
        </div>
        <div className="flex items-center gap-3">
          <Label htmlFor={densityId}>{t('density.label')}</Label>
          <Select
            id={densityId}
            className="w-44"
            value={density}
            onChange={(event) => {
              setDensity(event.target.value === 'compact' ? 'compact' : 'comfortable');
            }}
          >
            <option value="comfortable">{t('density.comfortable')}</option>
            <option value="compact">{t('density.compact')}</option>
          </Select>
          {density === 'compact' ? (
            <Rows4 aria-hidden="true" className="size-5 text-ink-3" />
          ) : (
            <Rows3 aria-hidden="true" className="size-5 text-ink-3" />
          )}
        </div>
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={openPalette}>
            {t('styleguide.palette.open')}
          </Button>
          <span className="text-sm text-ink-3">{t('styleguide.palette.intro')}</span>
        </div>
      </Demo>
    </Section>
  );
}

export function ScrollSection() {
  const t = useT();
  const rows = Array.from({ length: 14 }, (_, index) => index + 1);
  return (
    <Section id="rolagem" title={t('styleguide.sections.scroll')}>
      <ScrollArea
        label={t('styleguide.scroll.label')}
        className="h-44 max-w-sm border border-line bg-surface p-2"
      >
        <ul className="grid">
          {rows.map((index) => (
            <li
              key={index}
              className="flex min-h-row items-center rounded-sm px-3 text-md text-ink-2"
            >
              {t('styleguide.scroll.item', { index })}
            </li>
          ))}
        </ul>
        <p className="px-3 py-2 text-sm text-ink-3">
          {t('styleguide.plural.items', { count: rows.length })}
        </p>
      </ScrollArea>
    </Section>
  );
}
