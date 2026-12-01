import type { graph as source } from '../zh-CN/graph'

export const graph: typeof source = {
  kinds: {
    research: 'Research',
    mine: 'Your documents',
    web: 'Public web',
  },
  page: {
    title: 'Knowledge graph',
    searchPlaceholder: 'Find research or documents',
  },
  skeleton: {
    opening: 'Opening knowledge graph…',
  },
  scope: {
    note: 'Showing documents cited by your last {limit} research runs.',
    failed:
      '{count, plural, one {# research run could not be loaded, so its citations are missing.} other {# research runs could not be loaded, so their citations are missing.}}',
    retry: 'Retry',
  },
  emptySpace: {
    title: 'No research or documents in “{name}” yet',
    text: 'Add documents to the space or ask a question in it, and their connections will be highlighted here.',
    open: 'Open this space',
  },
  notices: {
    nothingVisible: 'No nodes match the current filters',
    showAll: 'Show all',
    noHitTitle: 'No research or documents contain “{query}”',
    noHitHint: 'Try a different keyword, or check the display toggles on the left.',
    idleNodes: 'Uncited documents',
    listSeparator: ', ',
    hidden: 'Hidden: {names}.',
    hiddenAll: 'All hidden: {names}.',
  },
  nodes: {
    label: '{kind}: {label}',
  },
  view: {
    title: 'Citation graph of research and documents',
  },
  zoom: {
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    fit: 'Fit to screen',
    hint: 'Drag nodes to move them, drag the background to pan, scroll to zoom, click a node for details',
  },
  detail: {
    label: 'Node details',
    close: 'Close details',
    citations: '{count, plural, one {# citation} other {# citations}}',
    sources: '{count, plural, one {# source} other {# sources}}',
    citedSources: 'Cited sources',
    citedBy: '{count, plural, one {Cited by # research run} other {Cited by # research runs}}',
    notCited: 'Not cited yet',
    registeredAt: 'Added {date}',
    uploadedAt: 'Uploaded {date}',
    citingResearch: 'Cited by this research',
    weight: '{count, plural, one {# citation} other {# citations}}',
    openReport: 'Open report',
    viewInLibrary: 'View in library',
    openOriginal: 'Open original ↗',
  },
  progress: {
    title: 'Mapping citations',
    done: 'Read citations from {done} / {total} research runs',
  },
  idleBanner: {
    text: '{count, plural, one {# document in your library hasn’t been used in any research yet} other {# documents in your library haven’t been used in any research yet}}',
    action: 'Research with them',
  },
  emptyCard: {
    title: 'Your graph will grow after your first research',
    text: 'Each research run and the documents it cites form a web, so you can see at a glance which documents are used most and which are never used.',
    startResearch: 'Start research',
    upload: 'Upload to library',
  },
  filters: {
    show: 'Show',
    space: 'Space',
    allSpaces: 'All spaces',
    showIdle: 'Show uncited documents',
    linkDistance: 'Link length',
  },
  failureCard: {
    title: 'Couldn’t draw the graph',
    retry: 'Retry',
    showPartial: 'View what loaded',
    reasonOnly: '{reason}.',
    allFailed:
      '{failed, plural, one {Citations for # research run couldn’t be loaded: {reason}.} other {Citations for all # research runs couldn’t be loaded: {reason}.}}',
    someFailed:
      '{failed, plural, one {Citations for # research run couldn’t be loaded ({reason}).} other {Citations for # research runs couldn’t be loaded ({reason}).}} {loaded, plural, one {The # that loaded is ready to view.} other {The # that loaded are ready to view.}}',
  },
}
