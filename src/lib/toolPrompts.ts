export function getToolStarterPrompts(slug: string, isKm: boolean): string[] {
  if (isKm) {
    switch (slug) {
      case 'ai-programming':
      case 'ai-coding-helper':
        return [
          'សរសេរកូដ HTML និង CSS បង្កើតកាតប្រវត្តិរូបស្អាតមួយ',
          'សរសេរ Function Python សម្រាប់បញ្ច្រាសអក្សរ និងពន្យល់ជំហាន',
          'សរសេរកូដ JavaScript បង្កើតម៉ាស៊ីនគិតលេខសាមញ្ញមួយ',
          'ជួយពិនិត្យ និងកែលម្អកូដរបស់ខ្ញុំឱ្យស្អាត និងលឿនជាងមុន',
        ];
      case 'ai-translator':
        return [
          'បកប្រែទៅជាភាសាខ្មែរ៖ "Education is the most powerful weapon to change the world."',
          'បកប្រែអត្ថបទខ្មែរទៅជាភាសាអង់គ្លេសផ្លូវការសម្រាប់ដាក់ពាក្យការងារ',
          'ពន្យល់ភាពខុសគ្នារវាងពាក្យ "Affect" និង "Effect" ជាភាសាខ្មែរ',
          'បកប្រែប្រយោគខាងក្រោមជាភាសាខ្មែរធម្មជាតិ និងងាយយល់',
        ];
      case 'ai-math-solver':
        return [
          'ដោះស្រាយសមីការ: 2x + 5 = 15 ដោយបង្ហាញជំហានលម្អិត',
          'គណនាដេរីវេនៃ f(x) = 3x² + 4x - 7 តាមជំហាន',
          'ពន្យល់ទ្រឹស្តីបទពីតាគ័រ ជាមួយឧទាហរណ៍ងាយយល់',
          'ដោះស្រាយប្រព័ន្ធសមីការ: x + y = 10 និង 2x - y = 5',
        ];
      case 'ai-research':
      case 'ai-doc-summarizer':
      case 'ai-pdf-reader':
        return [
          'សង្ខេបឯកសារ ឬរូបភាពដែលខ្ញុំភ្ជាប់ជាចំណុចសំខាន់ៗ',
          'រៀបចំគម្រោងស្រាវជ្រាវអំពីផលប៉ះពាល់នៃ AI ក្នុងការសិក្សា',
          'ដកស្រង់គំនិតសំខាន់ៗ និងពាក្យគន្លឹះពីអត្ថបទនេះ',
          'បង្កើតសំណួរស្រាវជ្រាវ ៥ ចំណុចសម្រាប់ប្រធានបទបច្ចេកវិទ្យា',
        ];
      case 'ai-quiz-generator':
      case 'ai-flashcards':
        return [
          'បង្កើតសំណួរប្រឡង ៥ សំណួរ អំពី HTML & CSS ព្រមទាំងចម្លើយ',
          'បង្កើត Flashcards ៦ សន្លឹក អំពីវាក្យសព្ទ IT សំខាន់ៗ',
          'បង្កើតលំហាត់គណិតវិទ្យា ៥ លំហាត់ កម្រិតមធ្យម ព្រមទាំងដំណោះស្រាយ',
          'បម្លែងកំណត់ត្រាមេរៀនរបស់ខ្ញុំទៅជាសំណួរត្រៀមប្រឡង',
        ];
      default:
        return [
          'ជួយពន្យល់គំនិតសំខាន់ៗអំពីប្រធានបទនេះឱ្យមានលំដាប់ស្អាត',
          'បង្កើតគំរូការងារ និងជំហានអនុវត្តជាក់ស្តែងសម្រាប់សិស្ស',
          'ពិនិត្យ និងកែលម្អអត្ថបទ ឬកិច្ចការដែលខ្ញុំភ្ជាប់មកជាមួយ',
          'សង្ខេបខ្លឹមសារមេរៀននេះជាចំណុចងាយចងចាំ',
        ];
    }
  }

  switch (slug) {
    case 'ai-programming':
    case 'ai-coding-helper':
      return [
        'Build a clean responsive HTML & CSS student profile card',
        'Write a Python function to reverse a string with edge cases',
        'Create a simple JavaScript counter you can preview live',
        'Review my attached code or screenshot and suggest fixes',
      ];
    case 'ai-translator':
      return [
        'Translate to natural Khmer: "Learning with AI makes studying faster."',
        'Translate a formal cover letter from Khmer to professional English',
        'Compare the meaning of two similar English academic phrases in Khmer',
        'Polish my bilingual paragraph for clarity and natural tone',
      ];
    case 'ai-math-solver':
      return [
        'Solve 2x + 5 = 15 step by step',
        'Find the derivative of f(x) = 3x² + 4x - 7 clearly',
        'Explain the Pythagorean theorem with a worked example',
        'Solve the attached math problem image step by step',
      ];
    case 'ai-research':
    case 'ai-doc-summarizer':
    case 'ai-pdf-reader':
      return [
        'Summarize the attached PDF or notes into key takeaways',
        'Create a structured research outline on AI in education',
        'Extract key definitions, themes, and questions from this text',
        'Compare pros and cons of two study approaches in a clean summary',
      ];
    case 'ai-quiz-generator':
    case 'ai-flashcards':
      return [
        'Generate a 5-question multiple choice quiz on web basics with answers',
        'Turn my study topic into 6 clean Q&A flashcards',
        'Create a quick practice test from the file I attached',
        'Generate intermediate JavaScript practice questions with explanations',
      ];
    default:
      return [
        'Break down this topic into clear headings and bullet points',
        'Give me a practical step-by-step example I can follow today',
        'Review and improve the document or image I attached',
        'Summarize the main concepts into an easy study guide',
      ];
  }
}

export function formatFriendlyAiError(rawMessage: string, isKm: boolean): string {
  const upper = rawMessage.toUpperCase();

  if (
    upper.includes('RATE LIMIT') ||
    upper.includes('QUOTA') ||
    upper.includes('RESOURCE_EXHAUSTED')
  ) {
    const secMatch = rawMessage.match(/(\d+)\s*s/i);
    const waitEn = secMatch ? `~${secMatch[1]}s` : 'about 1 minute';
    const waitKm = secMatch ? `ប្រហែល ${secMatch[1]} វិនាទី` : 'ប្រហែល ១ នាទី';

    if (isKm) {
      return `កូតាប្រើប្រាស់ AI ដល់កម្រិតបណ្តោះអាសន្នហើយ (Rate Limit / Quota)។ Key ឥតគិតថ្លៃមានកម្រិតចំនួនដងក្នុងមួយនាទី និងប្រចាំថ្ងៃ — សូមរង់ចាំ ${waitKm} រួចចុច «ព្យាយាមម្តងទៀត» ឬពិនិត្យ Billing/Quota នៅក្នុង Settings > Secrets ដើម្បីប្រើបានមិនកំណត់។`;
    }
    return `AI rate limit or quota reached. Free keys have per-minute and daily limits — wait ${waitEn} and click Retry, or check billing/quota in Settings > Secrets for higher limits.`;
  }

  if (
    upper.includes('HIGH DEMAND') ||
    upper.includes('TEMPORARILY BUSY') ||
    upper.includes('503') ||
    upper.includes('UNAVAILABLE')
  ) {
    return isKm
      ? 'ម៉ាស៊ីនមេ AI កំពុងមានអ្នកប្រើច្រើនបណ្តោះអាសន្ន។ សូមរង់ចាំបន្តិច រួចចុច «ព្យាយាមម្តងទៀត»។'
      : rawMessage;
  }

  if (upper.includes('NOT CONFIGURED') || upper.includes('GEMINI_API_KEY')) {
    return isKm
      ? 'មិនទាន់បានភ្ជាប់ Gemini API Key ទេ។ សូមជ្រើសរើស Key ក្នុង Settings > Secrets។'
      : rawMessage;
  }

  return rawMessage;
}
