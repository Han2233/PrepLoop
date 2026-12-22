// Test both the prepared exercise and the final wording spoken in the session.
export function hasJoinedQuestions(normalized: string) {
  return (
    /(?:哪|什么|如何|怎么|怎样)[^。?、]{0,24}、[\p{Script=Han}]{1,5}(?:哪|什么|如何|怎么|怎样)/u.test(
      normalized,
    ) ||
    /(?:谁|哪|什么|如何|怎么|怎样)[^。?]{0,36}并(?!发|行|列|非)(?:且)?[^。?]{0,12}(?:谁|哪|什么|如何|怎么|怎样)/u.test(
      normalized,
    )
  );
}
