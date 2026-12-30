import { z } from "zod"
import { resetPasswordSchema } from "./auth.schema"

// The database checks the same limits.
const optional = (schema: z.ZodString) => z.union([z.literal(""), schema])

export const organizationSchema = z.object({
  name: z.string().trim().min(1, "Enter the organization's name.").max(120, "Use 120 characters or fewer."),
  business_email: optional(z.string().trim().max(254, "Use 254 characters or fewer.").regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter a valid email, like name@company.com.")),
  business_phone: optional(z.string().trim().regex(/^[0-9+() ./-]{5,30}$/, "Use 5 to 30 digits, spaces, and + ( ) . / - only.")),
  business_address: z.string().trim().max(300, "Use 300 characters or fewer."),
  country: z.string(),
  default_currency: z.string().regex(/^[A-Z]{3}$/, "Choose a currency."),
  time_zone: z.string(),
  date_format: z.string(),
})
export type OrganizationValues = z.infer<typeof organizationSchema>

export const changePasswordSchema = z
  .object({ current: z.string().min(1, "Enter your current password."), password: z.string(), confirmPassword: z.string() })
  .superRefine((value, context) => {
    for (const issue of resetPasswordSchema.safeParse(value).error?.issues ?? []) context.addIssue({ code: "custom", path: issue.path as string[], message: issue.message })
    if (value.password && value.password === value.current) context.addIssue({ code: "custom", path: ["password"], message: "Choose a password that's different from your current one." })
  })
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>

const CODES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
const regions = new Intl.DisplayNames("en", { type: "region" })
export const COUNTRIES = Object.fromEntries(CODES.split(" ").map((code) => [code, regions.of(code) ?? code]).sort(([, a], [, b]) => a!.localeCompare(b!))) as Record<string, string>
