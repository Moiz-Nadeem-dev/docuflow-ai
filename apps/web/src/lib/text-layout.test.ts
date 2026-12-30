import { describe, expect, it } from "vitest"
import { boostContrast, layOutText } from "./text-layout"

const at = (str: string, x: number, y: number, width = str.length * 5) => ({ str, width, height: 10, transform: [10, 0, 0, 10, x, y] })

describe("layOutText", () => {
  it("puts pieces back in reading order, whatever order the PDF stores them in", () => {
    expect(layOutText([at("Total", 50, 100), at("INVOICE", 50, 700), at("171.72", 300, 100)])).toBe("INVOICE\nTotal\t171.72")
  })
  it("keeps each amount on its own row", () => {
    expect(layOutText([at("Paper", 50, 300), at("Labels", 50, 285), at("102.00", 400, 300.4), at("57.00", 400, 284.8)])).toBe("Paper\t102.00\nLabels\t57.00")
  })
  it("joins letters that were placed separately, and spaces words", () => {
    expect(layOutText([at("In", 50, 10, 10), at("voice", 60, 10, 25), at("no", 89, 10, 10)])).toBe("Invoice no")
  })
  it("returns nothing for a page without text", () => {
    expect(layOutText([at("  ", 0, 0)])).toBe("")
  })
})

describe("boostContrast", () => {
  const image = (greys: number[]) => new Uint8ClampedArray(greys.flatMap((g) => [g, g, g, 255]))
  it("stretches faded greys to the full range", () => {
    const pixels = image([...Array<number>(50).fill(120), ...Array<number>(50).fill(180)])
    expect(boostContrast(pixels)).toBe(true)
    expect([pixels[0], pixels[99 * 4]]).toEqual([0, 255])
  })
  it("reports a blank page", () => {
    expect(boostContrast(image(Array<number>(100).fill(250)))).toBe(false)
  })
  it("still sees a little text on a mostly blank page", () => {
    const pixels = image([...Array<number>(999).fill(255), 0])
    expect(boostContrast(pixels)).toBe(true)
    expect(pixels[999 * 4]).toBe(0)
  })
})
