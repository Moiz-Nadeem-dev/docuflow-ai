import { describe, expect, it } from "vitest"
import { toAppError } from "@/lib/errors"
import { passwordStrength, registerSchema } from "./auth.schema"

const valid = { fullName: "Ada Byron", email: "ada@example.test", password: "correct horse 9", confirmPassword: "correct horse 9", acceptTerms: true }
const errorFields = (patch: Partial<typeof valid>) =>
  registerSchema.safeParse({ ...valid, ...patch }).error?.issues.map((issue) => issue.path[0]) ?? []

describe("registerSchema", () => {
  it("accepts valid input and trims the name and email", () => {
    const result = registerSchema.parse({ ...valid, fullName: " Ada ", email: " ada@example.test " })
    expect(result).toMatchObject({ fullName: "Ada", email: "ada@example.test" })
  })

  it.each([
    ["fullName", { fullName: "   " }],
    ["email", { email: "ada@" }],
    ["confirmPassword", { confirmPassword: "different 9" }],
    ["acceptTerms", { acceptTerms: false }],
  ])("rejects a bad %s", (field, patch) => expect(errorFields(patch)).toEqual([field]))

  it("rejects passwords that are short, lack a number, or exceed bcrypt's limit", () => {
    for (const password of ["abc1", "onlyletters", "12345678", `é1${"é".repeat(40)}`]) {
      expect(errorFields({ password, confirmPassword: password })).toEqual(["password"])
    }
  })

  it("reports a mismatch together with other errors", () => {
    expect(errorFields({ fullName: "", confirmPassword: "x" }).sort()).toEqual(["confirmPassword", "fullName"])
  })
})

describe("passwordStrength", () => {
  it("rises with length and variety, and distrusts common patterns", () => {
    expect(passwordStrength("abc1")).toBe(0)
    expect(passwordStrength("Password12345!")).toBe(1)
    expect(passwordStrength("aaaaaaaaaaaaaaaa")).toBe(1)
    expect(passwordStrength("blue-Kettle-42-river")).toBe(4)
  })
})

describe("toAppError", () => {
  it("never passes raw database text to the user", () => {
    const { message } = toAppError({ code: "42501", message: 'permission denied for table "profiles"' })
    expect(message).not.toMatch(/permission|profiles/)
  })

  it("explains known auth errors and network failures", () => {
    expect(toAppError({ code: "invalid_credentials" }).message).toMatch(/don't match/)
    expect(toAppError(new TypeError("Failed to fetch")).code).toBe("offline")
  })
})
