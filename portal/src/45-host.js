// What the portal asks of the place it runs on. A place that says nothing gets the answers here.
// ---- the place it runs on ----
// The portal itself knows no host. Where something depends on one, it asks here, and a part for that host puts its own answer in.
// The program for a person's own machine is joined without any such part (portal/anywhere/build.mjs), and works with these.
// portal/test/host-test.mjs says no when a word or a habit of one host is anywhere else in the portal.
const HOST = {
  // Is the portal here to stay? Only then does it take its username in the directory.
  settled: async () => true,
  // Who is calling, for counting, and the time zone of the reader. The program that takes the call in says who it was.
  caller: (request) => String(request.headers.get("x-mazel-caller") || "unknown").trim(),
  zone: () => undefined,
  // An answer of the host's own to an address, to the front page, or on top of it. Nothing means the portal answers.
  answer: async () => null,
  front: async () => null,
  top: async () => "",
  isItYours: async () => null,
  // Was this portal made by a setup page, in the browser of its owner? And where somebody makes another one.
  fromSetupPage: () => false,
  setupPage: () => JOIN_URL,
  // A new version: may this portal put one in, how it starts, and the page where its owner can.
  mayUpdate: () => false,
  updateMark: async () => "",
  startUpdate: async () => {},
  updatePage: () => "/",
  timerRan: async () => "",
  nextRun: async () => null,
  // How many calls to the outside one run or one request makes at most.
  callsPerRun: 40,
  // Words that are true of one host only.
  cannotReach: () => null,
  newKey: () => [],
  turnsAway: "",
  moveHere: "",
  example: "mazel.example.com",
};
