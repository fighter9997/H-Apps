"""A plain text box for checking that H! Voice's typing reaches other apps.
Writes whatever is in the box to OUT every 200 ms. Linux CI only."""
import sys
import tkinter as tk

out = sys.argv[1]
root = tk.Tk()
root.title("paste-target")
root.geometry("600x120+100+100")
text = tk.Text(root, font=("DejaVu Sans", 14))
text.pack(fill="both", expand=True)
text.focus_force()


def dump():
    with open(out, "w", encoding="utf-8") as f:
        f.write(text.get("1.0", "end-1c"))
    root.after(200, dump)


root.after(300, dump)
root.mainloop()
