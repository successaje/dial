/**
 * How every component in OpenUI's standard library (`openuiLibrary` from
 * @openuidev/react-ui) is heard. The README matrix and the web /coverage page
 * are generated from this table, and a test checks it against the library.
 */
export type CoverageStatus = "full" | "partial" | "screen-only";

export interface CoverageRow {
  component: string;
  group: string;
  strategy: string;
  status: CoverageStatus;
}

export const COVERAGE: CoverageRow[] = [
  // Layout
  { component: "Stack", group: "Layout", strategy: "Children in order. No words of its own.", status: "full" },
  { component: "Card", group: "Layout", strategy: "A section: its header is read as a heading, then its contents.", status: "full" },
  { component: "Tabs / TabItem", group: "Layout", strategy: "A menu of tabs: “Press 1 for React.” Opens that tab's content with its own menu; star goes back.", status: "full" },
  { component: "Accordion / AccordionItem", group: "Layout", strategy: "Same as tabs: one option per section.", status: "full" },
  { component: "Carousel", group: "Layout", strategy: "Slides read one after another.", status: "full" },
  { component: "Modal", group: "Layout", strategy: "Read only while its open binding is true, title first.", status: "full" },
  { component: "Separator", group: "Layout", strategy: "Silent.", status: "full" },
  { component: "Steps / StepsItem", group: "Layout", strategy: "“Three steps. Step 1: title. Details.”", status: "full" },
  // Content
  { component: "CardHeader / InlineHeader", group: "Content", strategy: "Title and subtitle, as a heading.", status: "full" },
  { component: "TextContent", group: "Content", strategy: "Spoken. Markdown stripped; money read in words (₦4,500 → four thousand five hundred naira).", status: "full" },
  { component: "MarkDownRenderer", group: "Content", strategy: "Spoken, markdown stripped; code fences become “code shown on screen”.", status: "full" },
  { component: "Callout / TextCallout", group: "Content", strategy: "“Warning: title. Description.” Hidden when its visible binding is false.", status: "full" },
  { component: "Image / ImageBlock", group: "Content", strategy: "Its alt text: “Image: …”.", status: "full" },
  { component: "ImageGallery", group: "Content", strategy: "Count plus alt texts.", status: "full" },
  { component: "CodeBlock", group: "Content", strategy: "“A python snippet, 12 lines, is shown on screen.” Code is never read aloud.", status: "screen-only" },
  { component: "Label", group: "Content", strategy: "Spoken.", status: "full" },
  // Data
  { component: "Table / Col", group: "Data", strategy: "Summary (“A table of Day and Free, 3 rows. First row: …”) plus an option to go row by row: 6 next, 4 previous, 5 repeat. Row buttons become options.", status: "full" },
  { component: "EditableTable", group: "Data", strategy: "Read like a table. Editing cells stays on screen.", status: "partial" },
  { component: "BarChart / LineChart / AreaChart / HorizontalBarChart / RadarChart", group: "Charts", strategy: "One sentence (highest, lowest, trend), then a tone sweep where pitch follows the first series.", status: "full" },
  { component: "PieChart / RadialChart / SingleStackedBarChart", group: "Charts", strategy: "Largest share as a percentage, highest and lowest, plus a tone sweep.", status: "full" },
  { component: "ScatterChart / ScatterSeries / Point", group: "Charts", strategy: "Point count and direction of the relationship (computed correlation), plus a tone sweep along x.", status: "full" },
  { component: "Series / Slice", group: "Charts", strategy: "Read through their chart.", status: "full" },
  { component: "TagBlock / Tag", group: "Data", strategy: "“Tags: a, b and c.”", status: "full" },
  { component: "EntityList", group: "Data", strategy: "“Left: right” per row, header and footer included.", status: "full" },
  { component: "ListBlock / ListItem", group: "Data", strategy: "Items read in order; items with an action become options.", status: "full" },
  { component: "Snippet / Overview / Context / Composite / Visual card blocks", group: "Data", strategy: "Each item read as one sentence (title, metric, trend, price). Footer buttons and shared actions become options.", status: "full" },
  { component: "Text / BoldText / IconText / ImageText / ImageTextLarge", group: "Data", strategy: "Their words, inside the card that holds them.", status: "full" },
  { component: "MetricIndicatorInline / MetricIndicatorWithStrikethrough", group: "Data", strategy: "“₦48,200, up 8 percent, was ₦52,000.”", status: "full" },
  { component: "Icon", group: "Data", strategy: "Silent (decorative).", status: "full" },
  // Forms
  { component: "Form / FormControl", group: "Forms", strategy: "A field-by-field wizard, then a read-back of every answer, then the form's buttons as options. Star goes to the previous field, hash skips.", status: "full" },
  { component: "Input / TextArea", group: "Forms", strategy: "Numbers, phones and codes: keypad digits ending in #. Free text: speech-to-text, read back, “1 to keep, 2 to say it again.”", status: "full" },
  { component: "Select / SelectItem", group: "Forms", strategy: "A numbered menu. More than 8 options: 1–7 plus “8 for more”, star for the previous page.", status: "full" },
  { component: "RadioGroup / RadioItem", group: "Forms", strategy: "A numbered menu, current choice marked.", status: "full" },
  { component: "CheckBoxGroup / CheckBoxItem", group: "Forms", strategy: "“Press 4 to tick SMS reminder.” After a press: “SMS reminder is now ticked.”", status: "full" },
  { component: "SwitchGroup / SwitchItem", group: "Forms", strategy: "“Press 4 to turn on reminders.” After a press: “Reminders is now on.”", status: "full" },
  { component: "Chips / ChipItem, OptionCards / OptionCard", group: "Forms", strategy: "Single: a numbered menu. Multiple: toggle each, # when done.", status: "full" },
  { component: "Slider", group: "Forms", strategy: "Keypad number with its min and max checked.", status: "full" },
  { component: "DatePicker", group: "Forms", strategy: "Spoken date via speech-to-text, read back for confirmation.", status: "partial" },
  // Actions
  { component: "Button / Buttons / IconButton", group: "Actions", strategy: "“Press 1 to confirm. Press 3 for directions.” @Set/@Reset/@Run run locally with no model call; @ToAssistant asks the model; @OpenUrl says the link is on screen.", status: "full" },
  // Fallback
  { component: "Anything else", group: "Fallback", strategy: "Its readable text, or “There is a … on screen.” Never silence.", status: "partial" },
];

/** Voice-specific rules appended to OpenUI's generated system prompt. */
export const VOICE_PROMPT_RULES = [
  "This answer is ALSO rendered as a live phone call by Dial: text is spoken, buttons become 'press 1 for…' menus, inputs become keypad or speech entry.",
  "Keep every TextContent short: one or two spoken sentences. Phone callers cannot scroll back.",
  "Use at most 8 Buttons/options in any one menu. Put the most important action first.",
  "Give every Button a short verb-first label (Confirm, Change time, Book, Call me back).",
  "Prefer @Set/@Reset for in-place changes so pressing a key never needs a new answer.",
  "Never invent numbers: prices, stock and live data must come from Query() tool results or from the conversation context.",
];
