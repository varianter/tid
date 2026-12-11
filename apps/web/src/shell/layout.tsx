import { thisMonthInOslo, timeOfDayInOslo } from "@tid/calendar/osloClock";
import { Button, ColorMode, Icon, type IconName, Popover } from "@tid/ui";
import { attributes, layerTemplateId } from "@tid/via/attributes";
import { css, Style } from "hono/css";
import { raw } from "hono/html";
import type { PropsWithChildren } from "hono/jsx";
import { administrationPath } from "../administration/administration.url";
import { consultantPath, consultantsPath } from "../consultants/consultants.url";
import type { User } from "../domain/users/user";
import type { Flash } from "../framework/flash";
import { ownConsultantHoursPath } from "../monthClose/monthClose.url";
import { officeSummaryUrl } from "../officeSummary/officeSummary.url";
import { projectsPath } from "../projects/projects.url";
import { reportUrl } from "../reports/reports.url";
import { monthPath } from "../timesheet/timesheet.url";
import { TidSymbol, tidFaviconHref } from "./tidLogo";

export const vardeStylesheet = "https://varde.variant.dev/v/2.1.0/styles.css";

// Sets the scheme even without a saved one, so <theme-toggle> knows which way to flip.
const themeScript = `
  const saved = document.cookie.match(/(?:^|;\\s*)theme=(dark|light)\\b/)?.[1];
  document.documentElement.dataset.colorScheme =
    saved ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
`;

/** Lets the content security policy allow the theme script, and no other inline one. */
export const themeScriptSource = `'sha256-${new Bun.CryptoHasher("sha256").update(themeScript).digest("base64")}'`;

type LayoutProps = PropsWithChildren<{
  currentPath: string;
  user?: User;
  logoutUrl: string;
  /** The message from the form submission that redirected here, if any. */
  flash?: Flash;
  /** The bundled browser scripts, loaded on every page. */
  scriptSrcs: string[];
}>;

type NavigationSection = {
  heading?: string;
  /** `section` marks the link current; `href` is where it goes, when not straight to `section`. */
  links: { section: string; href?: string; label: string; icon: IconName }[];
};

// Each link goes straight to its page's canonical URL, which a bare section path redirects to.
// Month close picks its month from the database, so it keeps the redirects.
function navigationFor(user: User | undefined): NavigationSection[] {
  const month = thisMonthInOslo();
  const organization = user?.organization.slug;
  const sections: NavigationSection[] = [
    {
      links: [
        {
          section: "/timesheet",
          href: user && monthPath(user.id, month, false),
          label: "Timesheet",
          icon: "table",
        },
        {
          section: "/reports",
          href: organization && reportUrl.path({ organization, month, tab: "overview" }),
          label: "Reports",
          icon: "analytics",
        },
        {
          section: "/month-close",
          // Managers watch every organization; everyone else closes their own.
          href: user?.isManager ? undefined : ownConsultantHoursPath,
          label: "Month close",
          icon: "event_available",
        },
      ],
    },
    {
      heading: "Manage",
      links: [
        {
          section: "/projects",
          href: organization && projectsPath(organization),
          label: "Projects",
          icon: "folder",
        },
        { section: "/clients", label: "Clients", icon: "handshake" },
      ],
    },
  ];
  if (!user?.isManager) return sections;
  return [
    ...sections,
    {
      heading: "Admin",
      links: [
        {
          section: "/office-summary",
          href: officeSummaryUrl.path({ period: month }),
          label: "Office summary",
          icon: "bar_chart",
        },
        {
          section: "/consultants",
          href: organization && consultantsPath(organization),
          label: "Consultants",
          icon: "group",
        },
        {
          section: "/administration",
          href: administrationPath,
          label: "Administration",
          icon: "admin_panel_settings",
        },
      ],
    },
  ];
}

function isActive(section: string, currentPath: string) {
  return currentPath === section || currentPath.startsWith(`${section}/`);
}

export function Layout({ currentPath, user, logoutUrl, flash, scriptSrcs, children }: LayoutProps) {
  return (
    <html lang="en" class="surface-tinted">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {/* Inline and blocking, so a saved theme applies before the first paint. */}
        <script>{raw(themeScript)}</script>
        <link rel="icon" href={tidFaviconHref} />
        <link rel="stylesheet" href={vardeStylesheet} />
        {scriptSrcs.map((src) => (
          <script type="module" src={src} />
        ))}
        <Style />
        <Style>
          {css`
            /* Varde's display utilities would otherwise show an element marked hidden. */
            [hidden] { display: none !important; }
            html{
              --fade-color: var(--surface-tinted);
              background: linear-gradient(100deg in oklch, var(--fade-color), oklch(from var(--fade-color) l c h / 0.9) 20%, oklch(from var(--fade-color) l c h / 0.65) 40%, oklch(from var(--fade-color) l c h / 0.35) 60%, oklch(from var(--fade-color) l c h / 0.05) 80%, oklch(from var(--fade-color) l c h / 0));
            }
            @media (min-width: 900px) {
              #nav-popover { display: contents; }
              /* items-stretch on body would otherwise stretch the nav to the
                 full page height; a viewport height plus sticky keeps it a
                 sidebar that stays in view on pages taller than the screen. */
              #nav-popover nav {
                height: calc(100vh - 2 * var(--spacing-2xs));
                position: sticky;
                top: var(--spacing-2xs);
              }
              .menu-toggle { display: none; }
            }
            /* The menu button takes the top row on narrow screens, which leaves room beside it for
               the page's switcher, rather than under a title that fills the width. */
            @media (max-width: 899.98px) {
              [data-page-switcher] {
                position: absolute;
                top: var(--spacing-s);
                right: var(--spacing-s);
              }
            }
            /* The toast's popover spans the full width so the toast can be centred. Clicks on the
               empty space beside the toast go through to the page underneath. */
            #flash-message {
              background: none;
              pointer-events: none;
            }
            #flash-message > * {
              pointer-events: auto;
            }
            theme-toggle .v-icon {
              transition: opacity var(--interaction-transition-duration-enter) var(--interaction-transition-easing-entrance), rotate var(--interaction-transition-duration-enter) var(--interaction-transition-easing-entrance), scale var(--interaction-transition-duration-enter) var(--interaction-transition-easing-entrance);
            }
            [data-color-scheme="light"] theme-toggle [data-scheme="light"],
            [data-color-scheme="dark"] theme-toggle [data-scheme="dark"] {
              opacity: 0;
              scale: 0.5;
              rotate: -90deg;
              pointer-events: none;
            }
            :root{
              --vw-min: 320;
              --vw-max: 1240;
              --base-min: 1.15;
              --base-max: 1.15;
              --ratio-min: 1.2;
              --ratio-max: 1.2;
            }
            @view-transition {
              navigation: auto;
            }


            [data-transition="content"]{
              view-transition-name: content;
            }

            /* Controls such as tabs and filters stay put while the content they change slides in. A
               name of their own lifts them out of the content's snapshot. */
            [data-transition="steady"]{
              view-transition-name: match-element;
              view-transition-class: steady;
            }

            ::view-transition-old(.steady) {
              display: none;
            }

            ::view-transition-new(.steady) {
              animation: none;
            }

            ::view-transition-old(root),
            ::view-transition-new(root) {
              animation: none;
              mix-blend-mode: normal;
            }

            ::view-transition-old(content) {
              animation: none;
              opacity: 0;
            }

            ::view-transition-group(content) {
              animation-duration: 0s;
            }

            ::view-transition-new(content) {
              animation: content-enter 0.6s cubic-bezier(.32, .58, .2, 1) both;
              mix-blend-mode: normal;
            }

            @keyframes content-enter {
              from {
                opacity: 0;
                translate: 0 40px;
              }
            }

            @media (prefers-reduced-motion: reduce) {
              ::view-transition-new(content) {
                animation: none;
              }
            }
          `}
        </Style>
      </head>
      <body class="stack-h flex-nowrap items-stretch">
        {/* The surface is the drawer's. On wide screens it's `display: contents`, so the nav sits
            on the page's tint. */}
        <Popover
          id="nav-popover"
          class="surface-tinted b-all br-xl bc-subtle p-2xs"
          data-type="drawer"
          data-side="left"
        >
          <nav
            class="stack-v gap-4xs w-max-content w-full pl-xs-s pr-xs-s pt-m"
            style="min-width: 240px;"
            aria-label="Main"
          >
            <span class="stack-h flex-nowrap items-center gap-2xs fs-l fw-bold px-xs py-2xs mb-xs">
              <TidSymbol time={timeOfDayInOslo(new Date())} />
            </span>
            {navigationFor(user).map(({ heading, links }) => (
              <>
                {heading && (
                  <span class="fs-xs  ink-subtle px-xs pt-s pb-4xs fw-medium">{heading}</span>
                )}
                {links.map(({ section, href, label, icon }) => {
                  const active = isActive(section, currentPath);
                  return (
                    <a
                      href={href ?? section}
                      aria-current={active ? "page" : undefined}
                      class={`stack-h flex-nowrap items-center gap-xs px-xs py-2xs br-m ${active ? "surface-tinted ink-prominent" : "ink-subtle bg-wash:hover"}`}
                    >
                      <Icon name={icon} class="lh-snug fs-xs" />
                      <p class="fs-s">{label}</p>
                    </a>
                  );
                })}
              </>
            ))}
            {user && (
              <div class="stack-v mt-auto px-xs py-2xs">
                <a href={consultantPath(user.id)} class="fw-medium">
                  {user.name}
                </a>
                <a href={logoutUrl} class="fs-s ink-subtle">
                  Log out
                </a>
                <theme-toggle class="mt-xs w-full">
                  <Button
                    type="button"
                    class="pile w-full"
                    data-variant="outlined"
                    data-size="small"
                    aria-label="Toggle between light and dark color scheme"
                  >
                    <Icon name="dark_mode" data-scheme="dark" />
                    <Icon name="light_mode" data-scheme="light" />
                  </Button>
                </theme-toggle>
              </div>
            )}
          </nav>
        </Popover>

        <div class="b-l b-t bc-subtle br-bl-none br-br-none br-l br-tr-none flex-1 mt-2xs pos-relative py-0 surface-base w-min-0">
          <button
            type="button"
            data-size="small"
            popovertarget="nav-popover"
            class="v-button menu-toggle m-s"
            aria-label="Toggle navigation menu"
          >
            <Icon name="menu" /> Menu
          </button>
          {children}
        </div>

        {/* Outside `main`, so it stays in place while via swaps pages in and out of layers. A
            manual popover, so it can show above an open layer without closing it. */}
        <flash-message
          id="flash-message"
          class="v-popover px-s"
          popover="manual"
          data-type="drawer"
          data-side="top"
        >
          <div class="surface-base w-full w-max-5 mx-auto mt-s py-xs pl-xs pr-2xs b-all bc-subtle br-l shadow-high stack-h items-start gap-xs">
            <ColorMode palette="green" class="ink-subtle">
              <Icon name="check_circle" class="lh-snug" />
            </ColorMode>
            {/* Holds only the text, so a screen reader doesn't read the button out with it. */}
            <div
              id="flash-message-text"
              role="status"
              class="stack-v gap-4xs pr-s flex-1"
              {...{ [attributes.outOfBand]: true }}
            >
              {flash && <p class="fw-medium ink-prominent">{flash.title}</p>}
              {flash?.message && <p class="fs-s ink-subtle">{flash.message}</p>}
            </div>
            {/* This click is outside any open layer, so it closes that layer too. */}
            <Button
              type="button"
              class="aspect-square p-0 -my-2xs -mr-3xs"
              data-variant="plain"
              data-size="small"
              aria-label="Dismiss"
              popovertarget="flash-message"
              popovertargetaction="hide"
            >
              <Icon name="close" />
            </Button>
          </div>
        </flash-message>

        {/* What @tid/via clones for each `a[via-layer]` it opens. */}
        <template id={layerTemplateId}>
          {/* Only the surface: the page inside sets its own width and padding. */}
          <Popover role="dialog" class="" data-backdrop>
            <div
              class="m-2xs surface-base b-all bc-subtle shadow-mid br-l"
              style="height: calc(100% - ( var(--spacing-2xs) * 2 )); overflow-y: auto;"
              {...{ [attributes.layerContent]: true }}
            />
          </Popover>
        </template>
      </body>
    </html>
  );
}
