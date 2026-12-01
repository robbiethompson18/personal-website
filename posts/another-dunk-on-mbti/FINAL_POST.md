---
title: Another Dunk on MBTI
date: 2026-04-15
draft: false
rating: 4
---

In one of
[Aella’s recent posts](https://aella.substack.com/p/what-if-we-looked-at-all-of-questionspace), she
crowd-sources a ton of personal questions from the internet, gives them in a survey, and then does
[factor analysis](https://en.wikipedia.org/wiki/Factor_analysis) on the data. Most of the time,
$F_1$ (the biggest explanatory factor) is … politics (see for [yourself](https://chaosfactor.xyz/)).

The cynical explanation is: _Twitter is full of boneheads who asked questions like “is Elon Musk
cool."_ But I am not convinced. Anecdotally, people’s political opinions are very 'informative,'
more so than any personality test scores.

My theory: personality tests which are the least politics-loaded spread memetically. Some of the
biggest uses for MBTI are team-building and get-to-know-you activities. “I’m an INTJ” is a good
icebreaker _because_ it’s milquetoast. Imagine the counterfactual: “I’m 85th percentile economically
conservative, 91st percentile socially conservative, and I’m not going to dignify your request for
my pronouns with a response.”

In fact, Myers specifically wrote MBTI to have no bad types, only humans with "gifts differing."
Meanwhile in more rigorous tests like OCEAN, it's clear that you don't want to be neurotic.[^myers]

[^myers]:
    Myers wrote MBTI to match Jung's theory of types, in case you needed one more reason to not take
    this test seriously.

In nerd land, what makes a test ‘real’ is its predictive power. So let’s put
[MBTI](https://en.wikipedia.org/wiki/Myers%E2%80%93Briggs_Type_Indicator) and
[OCEAN (Big 5)](https://en.wikipedia.org/wiki/Big_Five_personality_traits) to the test. Can they
predict, or are they at least correlated with, things like your income and who you marry? How strong
are the correlations relative to other possible predictors like race or IQ?

![](charts/heatmap.png)

<span class="chart-src">More details in the [appendix](#appendix-methodology).</span>

Methodology: lazy. I asked Claude, and Claude looked up the answers from previous studies. I
corrected a bunch of errors in one pass; there might be more.

_Takeaways:_

1. Personality tests are bad at predicting life outcomes. Political affiliation is more predictive
   than any of them.
2. Few studies use MBTI, both because it's paywalled and because scientists know that it's bunk.
3. Race and IQ are both extremely predictive of life outcomes. IQ-deniers, please update,
   [this metric is important!](/blog/iq-is-definitely-real/). No one will update on race: HBD people
   and systemic bias people both have explanations which fit the data.
4. IQ predicts income better than parental SES. We live in a meritocracy.

Before you dunk on me in the comments - “_your income causes your political opinions, not the other
way around!_”[^2] - I know. The causal arrow goes both ways.[^3] The data is still interesting! And
the causal arrow _does not_ flip for race or parental SES.

[^2]: Or any other iteration of “_But x causes y, not vice versa,_”.

[^3]:
    A [British paper](@powdthavee) found that winning the lottery makes you more conservative. This
    was in line with British politics at the time: rich people were right wing.

## B Roll

You live 4 to 7 months longer if you were [born in Autumn](@doblhammer), so your Zodiac does predict
something.

OCEAN was constructed by pulling personality words from the dictionary, culling some based on vibes,
then asking people to rate themselves on a scale from 1 to $x$ for each of these words, then doing
factor analysis on the data. The opposite of openness is "conservative attitudes and right-wing
party preferences." In fact, openness corresponds with liberal ideology, [$r = .15$](@osborne).

Income is not at all correlated with politics, $r=0$. You could appeal to Simpson's Paradox and
adjust for confounders, but I'm skeptical.

Some of the most creative survey questions from Aella’s respondents:

> Sometimes it’s good to murder. Not self-defense when under attack, but premeditated murder.

> I would feel inclined to engage in sexual behavior with a clone of myself, given the opportunity.

> In group chats, I lurk more than I comment

> I am more sentient than most people

> It’s a disappointment if a person needs light to go to the bathroom in their own home

> Help I’m trapped in the server room hosting this survey! Only selecting strongly agree will free
> me

[Full list of questions](https://chaosfactor.xyz/averages/) from Aella’s survey.

## Appendix: Methodology

```claude
Every cell is a correlation taken from a published study or a public dataset. On 2026-11-30 two copies of Claude checked each cell against its primary source, which replaced most of the numbers in the original version of this chart. The rules:

- Each column has one outcome definition and one statistic. Correlations are observed (not corrected for measurement error) wherever the source reports them.
- No extrapolation. If no study measured a predictor against an outcome, the cell is blank. This blanks most of MBTI: its four scales measure much the same things as four of the Big Five ([McCrae & Costa 1989](@mccrae)), but nobody has published all four against job performance, income, divorce, mortality or marriage, and that overlap isn't used to fill the gaps.
- Cells show the size of the correlation, ignoring its direction. Race and Zodiac are etas (the share of the outcome's spread that group membership explains, square-rooted).
- Big Five (all) and MBTI are multiple correlations, R. Regress the outcome on all the scale scores at once (ordinary least squares), predict each person's outcome from that fit, and correlate the prediction with the actual outcome. If the scales were uncorrelated with each other, R² would be the sum of the squared single-scale correlations; since they overlap, R² = r′S⁻¹r, where r holds the scale-outcome correlations and S the correlations between scales. R is never below the best single scale and has no sign. Example: MBTI's letters correlate with years of schooling at −.01 (I), .21 (N), −.06 (F) and .00 (P), so R ≈ .23, nearly all of it intuition. Spouse Similarity is the exception: there's no single outcome to regress, so both rows use the average of their per-scale spouse correlations.
- Rows are ordered by how far they sit above or below each column's average, averaged over the cells they have, so blanks in weak columns don't flatter a row.
- The data spans countries and decades: US surveys from 2010 to 2024 for race and politics, Nordic registers for some IQ and Zodiac cells, and meta-analyses of studies going back to the 1960s for the Big Five. Politics is era-specific: its education and income correlations changed sign or size between 2010-18 and 2021-24. Parental SES is whatever composite each source used, and the choice matters: its marriage-rate correlation is .02 with parents' education and occupation, and .22 with parents' income rank.

**Spouse Similarity** is the correlation between spouses on the predictor itself. IQ and the five traits are meta-analytic means from [Horwitz et al. (2023)](@horwitz); Big Five (all) and MBTI are the averages of their scales, since a combined score isn't defined for couples. Race is Cramér's V on husband's and wife's race in the [2023 Current Population Survey](@cps), where 89% of couples share a race. Parental SES is spouses' correlation in parental wealth, adjusted for race and age, from [Charles, Hurst & Killewald (2013)](@charles). Politics is spouses' party-support correlation from [Alford et al. (2011)](@alford). MBTI averages the per-letter match across 167 couples in [Sherman (1981)](@sherman). Zodiac is the excess of same-sign couples among 10 million in the 2001 England and Wales census, from [Voas (2007)](@voas).

**Education** is adult attainment (years of schooling or highest degree), not grades. IQ and parental SES (an SES index) are raw correlations from [Strenze (2007)](@strenze)'s meta-analysis of longitudinal studies. Race is eta of years of schooling across five groups in the [2023 CPS](@cps). Politics is party ID against years of schooling in the [General Social Survey](@gss), 2021-24. The Big Five come from [Damian et al. (2015)](@damian): 81,075 students measured in 1960 on Big-Five-like scales and followed for 11 years. MBTI is the multiple correlation of the four letters with schooling among 11,726 adults in the publisher's databank, from the [1985 MBTI Manual](@mbti-manual); 78% of them were college graduates, so it isn't a head-to-head comparison with Damian's sample. Zodiac is quarter of birth from [Angrist & Krueger (1991)](@angrist), which reflects school-entry rules, not the stars.

**Job Performance** is the observed correlation with supervisor ratings. IQ and the Big Five are mean observed validities from [Sackett et al. (2022)](@sackett); Big Five (all) combines them using the trait intercorrelations in [van der Linden et al. (2010)](@vanderlinden). Race is an eta built from the Black-White and Hispanic-White gaps in [Roth, Huffcutt & Bobko (2003)](@roth), weighted by 2023 employment shares. Zodiac is sun sign against ratings for 32,878 employees in [Lu et al. (2020)](@lu). No study measures parental SES, politics, or all four MBTI scales against job performance.

**Income** is the person's own income or earnings. IQ and parental SES are raw correlations from [Strenze (2007)](@strenze). Race is eta of log annual earnings for earners aged 25-64 in the [2023 CPS](@cps). Politics is party ID against own income in the [GSS](@gss), 2021-24; it was .10 in 2010-18. The Big Five are salary correlations from [Ng et al. (2005)](@ng), which reports only values corrected for measurement error, about 10% above observed ones; Big Five (all) combines them with [van der Linden et al. (2010)](@vanderlinden)'s intercorrelations. Zodiac is the wage gap for men born in the first quarter, from [Angrist & Krueger (1991)](@angrist).

**Divorce** is divorce among people who married. Conscientiousness, agreeableness and neuroticism average prospective studies in [Roberts et al. (2007)](@roberts). That review didn't pool extraversion or openness, and the one large study with all five traits ([Solomon & Jackson 2014](@solomon)) finds effects a third the size over a 4-year window, so those cells are blank rather than mixing the two. IQ comes from 68,150 married Finnish men in [Aspara et al. (2018)](@aspara). Race, parental SES (parents' education and father's occupation) and politics are ever-divorced among ever-married adults in the [GSS](@gss), 2010-24 (politics 2021-24). Zodiac is a couple's sign pairing against divorce in Swedish registers, from [Helgertz & Scott (2020)](@helgertz).

**Mortality** is the correlation with dying during a study's follow-up. IQ, parental SES (childhood and adult measures mixed) and four of the Big Five come from [Roberts et al. (2007)](@roberts), which put them side by side; it didn't pool openness. Race converts the adjusted hazard ratios for 1.6 million National Health Interview Survey respondents in [Mirel et al. (2020)](@mirel) at that study's death rate, and politics does the same with the Republican vs. Democrat hazard ratio from [Pabayo, Kawachi & Muennig (2015)](@pabayo). Zodiac is birth month against death among 6.2 million Swedes in [Ueda et al. (2013)](@ueda). The autumn-born lifespan advantage in the B Roll measures age at death, a different statistic, so it isn't in the chart.

**Marriage Rate** is currently married vs. not, adults aged 25-64. IQ (the GSS's 10-word vocabulary test, its only cognitive measure), parental SES and politics come from the [GSS](@gss), 2010-24 (politics 2021-24); race is from the [2023 CPS](@cps). The Big Five cells are blank: the best study, [Stern et al. (2024)](@stern), measures never having married by about age 68, an outcome rare enough to shrink correlations, and finds tiny effects anyway (extraversion .05, conscientiousness .04). Zodiac is blank for the same reason: the only data is ever-married by 45, by birth month.
```

{@powdthavee}: Powdthavee & Oswald (2014), "Does Money Make People Right-Wing and Inegalitarian? A
Longitudinal Study of Lottery Winners," IZA Discussion Paper 7934 —<!-- @claude em dash --> British
panel data; lottery winners shift right and become less egalitarian, scaling with win size.
<https://www.iza.org/publications/dp/7934>

{@doblhammer}: Doblhammer & Vaupel (2001), "Lifespan depends on month of birth," _PNAS_
98(5):2934–2939. People born in autumn outlive those born in spring by about 4–7 months (Austria,
Denmark); a prenatal/seasonal effect, not astrology.
<https://www.pnas.org/doi/10.1073/pnas.041431898>

{@osborne}: Osborne, Satherley & Sibley (2021), "Personality and ideology: A meta-analysis of the
reliable, but non-causal, association between Openness and conservatism," in _The Oxford Handbook of
Behavioral Political Science_. 232 samples, N = 575,691; Openness vs conservatism r = −.145.
<https://doi.org/10.31234/osf.io/esrku>

{@mccrae}: McCrae & Costa (1989), "Reinterpreting the Myers-Briggs Type Indicator from the
perspective of the five-factor model of personality," _Journal of Personality_ 57(1):17–40. E–I,
S–N, T–F and J–P correlate about .7, .7, .45 and .5 with Extraversion, Openness, Agreeableness and
Conscientiousness. <https://doi.org/10.1111/j.1467-6494.1989.tb00759.x>

{@horwitz}: Horwitz, Smith, et al. (2023), "Evidence of correlations between human partners based on
systematic reviews and meta-analyses of 22 traits," _Nature Human Behaviour_ 7:1568–1583. Spouse
correlations for IQ (.44) and each Big Five trait.
<https://pmc.ncbi.nlm.nih.gov/articles/PMC10967253/>

{@cps}: US Census Bureau, Current Population Survey Annual Social and Economic Supplement 2023,
public-use microdata. Claude's calculations of race etas and same-race couples.
<https://www.census.gov/data/datasets/time-series/demo/cps/cps-asec.2023.html>

{@charles}: Charles, Hurst & Killewald (2013), "Marital sorting and parental wealth," _Demography_
50(1):51–70. Spouses' parental wealth correlates about .4 after controlling for race and age.
<https://doi.org/10.1007/s13524-012-0144-6>

{@alford}: Alford, Hatemi, Hibbing, Martin & Eaves (2011), "The politics of mate choice," _Journal
of Politics_ 73(2):362–379. Spouses' party support correlates .60 (n = 4,547).
<https://doi.org/10.1017/s0022381611000016>

{@sherman}: Sherman (1981), "Typology and problems in intimate relationships," _Research in
Psychological Type_ 4:4–23. MBTI letter matches across 167 couples. No online copy.

{@voas}: Voas (2007), "Ten million marriages: A test of astrological 'love signs'," working paper,
University of Manchester. Same-sign couples in the 2001 England and Wales census barely exceed
chance. <https://magonia.com/wp-content/uploads/2018/04/voas-astrology.pdf>

{@strenze}: Strenze (2007), "Intelligence and socioeconomic success: A meta-analytic review of
longitudinal research," _Intelligence_ 35:401–426. Raw correlations with education, IQ .49 and SES
index .41; with personal income, IQ .22 and SES index .15.
<https://gwern.net/doc/iq/ses/2007-strenze.pdf>

{@gss}: NORC, General Social Survey cumulative file 1972–2024. Claude's calculations for race,
parental SES, politics and the vocabulary test. <https://gss.norc.org/get-the-data>

{@damian}: Damian, Su, Shanahan, Trautwein & Roberts (2015), "Can personality traits and
intelligence compensate for background disadvantage? Predicting status attainment in adulthood,"
_Journal of Personality and Social Psychology_ 109(3):473–489. Project Talent, 81,075 students.
<https://doi.org/10.1037/pspp0000024>

{@mbti-manual}: Myers & McCaulley (1985), _Manual: A Guide to the Development and Use of the
Myers-Briggs Type Indicator_, Consulting Psychologists Press. Tables 4.10–4.11, type by education
for 11,726 adults. <https://archive.org/details/manualguidetode00myer>

{@angrist}: Angrist & Krueger (1991), "Does compulsory school attendance affect schooling and
earnings?," _Quarterly Journal of Economics_ 106(4):979–1014. Schooling and wages by quarter of
birth. <https://doi.org/10.2307/2937954>

{@sackett}: Sackett, Zhang, Berry & Lievens (2022), "Revisiting meta-analytic estimates of validity
in personnel selection," _Journal of Applied Psychology_ 107(11):2040–2068. Mean observed
validities: cognitive ability .24, conscientiousness .16, the other traits .04–.08.
<https://doi.org/10.1037/apl0000994>

{@vanderlinden}: van der Linden, te Nijenhuis & Bakker (2010), "The general factor of personality: A
meta-analysis of Big Five intercorrelations and a criterion-related validity study," _Journal of
Research in Personality_ 44(3):315–327. <https://doi.org/10.1016/j.jrp.2010.03.003>

{@roth}: Roth, Huffcutt & Bobko (2003), "Ethnic group differences in measures of job performance: A
new meta-analysis," _Journal of Applied Psychology_ 88(4):694–706. Black–White d = .27,
Hispanic–White d = .04 on overall ratings. <https://doi.org/10.1037/0021-9010.88.4.694>

{@lu}: Lu, Liu, Liao & Wang (2020), "Disentangling stereotypes from social reality: Astrological
stereotypes and discrimination in China," _Journal of Personality and Social Psychology_
119(6):1359–1379. Sun sign doesn't predict performance ratings for 32,878 employees.
<https://doi.org/10.1037/pspi0000237>

{@ng}: Ng, Eby, Sorensen & Feldman (2005), "Predictors of objective and subjective career success: A
meta-analysis," _Personnel Psychology_ 58(2):367–408. Big Five vs salary, corrected for
unreliability. <https://doi.org/10.1111/j.1744-6570.2005.00515.x>

{@roberts}: Roberts, Kuncel, Shiner, Caspi & Goldberg (2007), "The power of personality,"
_Perspectives on Psychological Science_ 2(4):313–345. Personality, IQ and SES against divorce and
mortality on one scale.
<https://projects.ori.org/lrg/PDFs_papers/Roberts_etal_2007_Power_of_personality_PPS.pdf>

{@solomon}: Solomon & Jackson (2014), "Why do personality traits predict divorce? Multiple pathways
through satisfaction," _Journal of Personality and Social Psychology_ 106(6):978–996. N = 8,206.
<https://doi.org/10.1037/a0036190>

{@aspara}: Aspara, Wittkowski & Luo (2018), "Types of intelligence predict likelihood to get married
and stay married," _Personality and Individual Differences_ 122:1–6. Each subtest predicts staying
married at r ≈ .05. <https://doi.org/10.1016/j.paid.2017.09.028>

{@helgertz}: Helgertz & Scott (2020), "The validity of astrological predictions on marriage and
divorce," _Genus_ 76:34. Swedish registers; "good" sign pairings don't divorce less.
<https://doi.org/10.1186/s41118-020-00103-5>

{@mirel}: Mirel, El Burai Félix, Zhang, Golden & Cox (2020), "Comparative analysis of the National
Health Interview Survey public-use and restricted-use linked mortality files," _National Health
Statistics Reports_ 143. Hazard ratios 1.05 (Black) and 0.83 (Hispanic) vs White.
<https://www.cdc.gov/nchs/data/nhsr/nhsr143-508.pdf>

{@pabayo}: Pabayo, Kawachi & Muennig (2015), "Political party affiliation, political ideology and
mortality," _Journal of Epidemiology and Community Health_ 69(5):423–431. Republican vs Democrat
hazard ratio 0.97. <https://doi.org/10.1136/jech-2014-204803>

{@ueda}: Ueda, Edstedt Bonamy, Granath & Cnattingius (2013), "Month of birth and mortality in
Sweden: A nation-wide population-based cohort study," _PLoS ONE_ 8(2):e56425.
<https://doi.org/10.1371/journal.pone.0056425>

{@stern}: Stern, Krämer, Schumacher, MacDonald & Richter (2024), "Differences between lifelong
singles and ever-partnered individuals in Big Five personality traits and life satisfaction,"
_Psychological Science_ 35(12):1364–1381. <https://doi.org/10.1177/09567976241286865>
