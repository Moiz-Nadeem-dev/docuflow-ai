;(function () {
  var theme = "dark"
  try {
    theme = localStorage.getItem("docuflow-theme") || "dark"
  } catch {
    // Storage can be blocked; the default theme still applies.
  }
  var dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
  document.documentElement.classList.toggle("dark", dark)
})()
