document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    const field = document.getElementById(chip.dataset.target);
    const phrase = chip.dataset.fill;
    const entries = field.value.split(", ").filter(Boolean);
    const selected = chip.getAttribute("aria-pressed") === "true";

    field.value = selected
      ? entries.filter((entry) => entry !== phrase).join(", ")
      : [...entries, phrase].join(", ");
    chip.setAttribute("aria-pressed", String(!selected));
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
});

window.addEventListener("clinicnotes:sync-complete", () => {
  document.querySelectorAll(".sync-stamp").forEach((stamp) => {
    stamp.classList.remove("sync-complete");
    void stamp.offsetWidth;
    stamp.classList.add("sync-complete");
    stamp.addEventListener("animationend", () => stamp.classList.remove("sync-complete"), { once: true });
  });
});
