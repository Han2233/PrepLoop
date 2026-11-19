# Interview Practice with Grounded Feedback

**COMP7607 Natural Language Processing Course Project Proposal**

## 1 Team members

| Name |
| --- |
| Zhao Hongyi |
| Huang Haocong |
| Huang Yishan |
| Xia Chunqiu |
| Xiong Zixiang |

## 2 Project goal

We propose a web application that connects interview preparation, mock interviews and review of recorded interviews through a visual learning workspace. The first version will support backend development and AI application development roles. Users will create a preparation project for a target role, provide a resume and job description, and keep several interviews and learning activities within that project.

The main NLP problem is producing useful feedback from incomplete, informal and sometimes incorrectly transcribed answers. A fluent response from a language model can still misidentify a mistake, overlook an important omission or assume experience that the candidate never described. We will investigate whether feedback supported by transcript evidence, role-specific assessment criteria and retrieved reference material is more reliable than general feedback from the same model.

The system will identify gaps that can be supported by the available evidence, select follow-up questions and recommend a relevant learning activity. Its initial technical scope includes databases, caching and API design for backend roles, and retrieval-augmented generation, tool use and evaluation for AI application roles. Additional roles will be supported through separate configurations and reference collections. The prototype will include audio uploads from the first release; video interviews and live coding assessment are outside this project's scope.

## 3 Proposed approach

The workflow supports preparation and learning before interviews, spoken mock interviews, and subsequent review, targeted learning and further practice. Recent research combines LLM-based interview simulation with adaptive questions and dialogic feedback [1].

**Illustrative workflow.** A candidate uploads a resume mentioning Redis and a job description that emphasises caching. Before the interview, they open a visual lesson from the preparation checklist, ask the lesson agent a question and complete an exercise. During the mock interview, the agent asks how cached data are updated and follows up on the candidate's answer. Afterwards, the review links supported findings to transcript quotations, audio timestamps and reference material. The candidate revisits a relevant lesson or practises explaining their answer. They then answer again and compare both attempts under the same assessment criteria.

### Preparation and learning before the interview

Each role configuration will define skills, question templates, assessment criteria and reference materials. We will curate short reference cards from official technical documentation and retain their source links. Resume and job-description analysis will produce a preparation checklist. Before an interview, users can open a lesson for any selected skill, ask the lesson agent questions and complete practice items. Resume claims will remain unverified until supported by interview answers.

### Mock interview dialogue

A planner will select skills to practise. An interviewer will ask about project experience and technical knowledge, with spoken questions and either recorded or typed answers. A program-controlled dialogue state will manage turns, saving and termination; model outputs will supply the question content and follow-up suggestions. Each main question will allow at most two follow-ups by default. For example, a claim about improving performance with caching may lead to questions about measurement, invalidation and the candidate's own contribution. Feedback on the candidate's answers will be shown after the session.

### Post-interview review

Users can review a completed mock interview or upload a recording from another interview. Uploaded recordings will be processed by an asynchronous speech recognition service that returns speaker labels and timestamps. Users will identify the candidate's speaker label, correct technical terms and adjust question-answer boundaries before review. Speaker labels alone will not be treated as verified identities. Mock interviews and imported recordings will share a question-answer representation with transcript versions and audio locations.

The reviewer will retrieve reference cards using the question, answer and skill tags, then generate structured findings. Each finding will contain the relevant skill, an answer quotation, an audio timestamp when available, the assessment criterion, supporting reference material and a suggested next action. Retrieval will follow the general approach of conditioning generation on external evidence [2]; we will use existing model APIs without training a new foundation model.

A separate verification pass will check whether a finding is supported by the cited answer and reference. Unclear audio, missing context or disputed speaker assignment should produce an insufficient-evidence result. Knowledge gaps will lead to short lessons and practice questions. Unclear expression will lead to a re-answer exercise. Missing project details will prompt the user to supply facts. Completing a lesson will update learning progress; later answers will provide evidence of improvement.

Feedback will identify specific answer-level issues and clear improvement steps, informed by recent research on LLM-generated formative feedback [3].

The review interface will synchronise audio playback with highlighted transcript passages and question markers on a timeline. Selecting a finding will open its answer evidence and relevant learning activity.

### Interactive learning and repeated practice

The same learning workspace will be accessible from the preparation checklist before an interview and from feedback afterwards.

A skill map will group topics by role and show which remain unassessed, have identified gaps, have been studied or have been reassessed. Each status will link to its supporting interview or learning activity. Short lessons will combine stepwise slides, annotated diagrams, spoken explanations and embedded questions. For example, a RAG lesson can show how a query passes through retrieval and answer generation. Users can ask the lesson agent questions and practise within the lesson.

The lesson design draws on recent research combining structured course content with LLM-driven classroom interaction [4].

A comparison view will place earlier and later answers alongside feedback under the same assessment criteria, making changes visible without treating lesson completion as proof of mastery.

### System architecture and implementation

The planner, interviewer, reviewer and lesson agents will use separate prompts and tools within each preparation project. Program logic will control task transitions and validate outputs. Role configurations, answer evidence and reference materials will provide shared context.

The application will use Next.js, TypeScript and PostgreSQL. Separate business records will store preparation projects, interviews, transcript revisions, findings and learning tasks. Model and speech services will use replaceable adapters. A shared test deployment will provide individual accounts and isolate each user's files and records. Background audio jobs will persist their provider task IDs so that page closure or retries do not restart the same transcription unnecessarily. Uploaded recordings will require the uploader to confirm permission to use them.

Expected outputs are a working prototype, role configurations, an annotated evaluation set and an experimental report.

## 4 Experimental plan

### Evaluation scope

We will assess personalised interview dialogue, feedback reliability and learning support. Following scenario-based tutoring assessments in DeepTutor [5], we will combine controlled comparisons with learning-quality and usability evaluations.

Feedback quality will be the main quantitative experiment. Smaller evaluations of dialogue, audio review and learning support will reuse selected scenarios. Prompts and evaluation settings will be frozen before each formal comparison.

### Data and annotation

We plan to construct 60 text question-answer cases, with 30 for each role, using fictional resumes, job descriptions and manually written answers. Cases will cover correct answers, partial answers, factual mistakes and insufficient information. Twenty cases will be used for development and 40 for held-out evaluation. Splits will be made by question family and project scenario to keep closely related paraphrases together.

Two team members will independently annotate expected assessment points, answer evidence and whether a judgment is possible. We will report agreement before resolving disagreements. Annotations will distinguish omissions from unsupported claims about ability or experience. Held-out answers and annotations will be excluded from reference collections and prompt examples.

Dialogue and learning subsets will be selected before viewing test outputs. Reused scenarios will not be counted as additional independent samples.

### Feedback and review quality

We will compare two conditions on the same 40 held-out answers.

| Condition | Information and processing |
| --- | --- |
| Direct LLM feedback | The same base model receives the role, resume, job description, question, answer and relevant conversation history. A carefully designed prompt asks for supported problems, clarification where needed and concrete next steps. |
| Proposed review workflow | The same case is processed using the role-specific criteria, reference material, structured findings and verification described in Section 3. |

Both conditions will use identical candidate context, model versions and generation settings. The comparison evaluates the complete review workflow, without attributing improvements to individual components.

Primary measures will be problem-detection precision and recall, together with unsupported negative judgments on insufficient-information cases. Findings will be matched one-to-one to annotated assessment points. Empty feedback will not receive perfect precision, and missed problems will reduce recall. We will additionally rate whether the next step addresses the identified issue and gives a concrete action, using a short, predefined 0–2 rubric.

One evaluator will assess all 80 final outputs in random order with condition names hidden. A second will independently assess both outputs for ten prespecified cases, giving 20 overlapping assessments. We will report agreement and resolve disagreements. Citation patterns may still reveal a condition, so complete blinding is not assumed.

Evidence-link correctness and support from cited references will be checked within the proposed system. The baseline's claims will be judged against the same gold annotations, rather than penalised simply for lacking external citations. We will report pooled results, descriptive role breakdowns and uncertainty from paired resampling of question families.

We will report token usage, API costs, end-to-end latency and failed cases. The 80 main-experiment outputs require approximately 120 model calls if review and verification each use one call. Development calls, retries and component evaluations will be recorded separately.

### Preparation and dialogue evaluation

We will select six short scenarios, three per role, from the existing case backgrounds. Each will contain a fixed initial answer, unresolved assessment points and a hidden fact sheet describing the candidate's experience.

We will compare the proposed interview workflow with a directly prompted LLM interviewer. Both will receive the same role, resume, job description and conversation context, and may ask up to two relevant follow-ups. A team member will answer according to the hidden fact sheet, revealing only information requested by each question. The fact sheet will not be given to either interviewer, and condition order will be counterbalanced.

Reviewers will record question relevance, repetition, unsupported assumptions and how many predefined unclear assessment points are resolved. The preparation checklist and main-question selection will also be checked for alignment with the role and candidate background using these scenarios. Results will be reported as counts and illustrative cases, without broad claims from this small sample.

### Audio review evaluation

Volunteers will record three project-specific mock interviews of approximately two to three minutes, covering both roles and Chinese speech with English technical terms. Two question-answer segments from each recording will be selected for detailed inspection.

We will compare feedback from raw ASR text with feedback from manually corrected text. Corrections will restore the actual speech without repairing the candidate's technical mistakes. For this diagnostic, speaker assignments, question-answer boundaries and reference passages will be held constant across versions. The six segments will therefore produce twelve final review outputs.

We will record technical-term errors, downstream findings introduced or missed because of transcription, and changes after correction. We will also check whether feedback links reach the intended audio segment and transcript passage. This is a small diagnostic of the recording-review workflow, rather than a general benchmark of speech recognition or speaker diarisation.

### Learning quality and usability evaluation

Six prespecified held-out cases, covering different skills and feedback needs, will test whether recommended actions match the identified problem, using the routing criteria in Section 3.

For cases routed to a lesson, reviewers will inspect the explanation, slides or diagrams, one lesson-agent exchange and the associated practice question. A short rubric will cover factual correctness, alignment with the diagnosed need and relevance of the interactive response and practice. Cases where the system fails to identify a need or selects an inappropriate activity will remain in the results.

Three to five participants will complete predefined tasks involving evidence location, skill-map navigation, lesson questions or practice, and answer revision and comparison. We will record task completion, navigation errors, completion time and comments on visual explanations.

The earlier and later answers will be reviewed using the same criteria. Any changes will be reported as short-term observations; this pilot does not establish that the interface causes lasting learning improvements.

### Reproducibility and limitations

We will preserve prompts, model versions, reference sources and evaluation settings. Functional checks will cover user isolation, interrupted background jobs and traceability after transcript edits.

The constructed cases, team-member annotators and small participant sample will constrain generalisation. We will report observed feedback, dialogue and learning-support quality without claiming improved hiring outcomes or proven long-term learning gains.

## References

[1] T. Daryanto, X. Ding, L. T. Wilhelm, S. Stil, K. M. Knutsen, and E. H. Rho, “Conversate: Supporting Reflective Learning in Interview Practice Through Interactive Simulation and Dialogic Feedback,” *Proceedings of the ACM on Human-Computer Interaction*, vol. 9, no. GROUP, Art. 009, pp. 1–32, 2025. [https://doi.org/10.1145/3701188](https://doi.org/10.1145/3701188).

[2] A. Asai, Z. Wu, Y. Wang, A. Sil, and H. Hajishirzi, “Self-RAG: Learning to Retrieve, Generate, and Critique through Self-Reflection,” in *International Conference on Learning Representations (ICLR)*, 2024. [https://proceedings.iclr.cc/paper_files/paper/2024/hash/25f7be9694d7b32d5cc670927b8091e1-Abstract-Conference.html](https://proceedings.iclr.cc/paper_files/paper/2024/hash/25f7be9694d7b32d5cc670927b8091e1-Abstract-Conference.html).

[3] J. Steiss et al., “Comparing the Quality of Human and ChatGPT Feedback of Students’ Writing,” *Learning and Instruction*, vol. 91, Art. 101894, 2024. [https://doi.org/10.1016/j.learninstruc.2024.101894](https://doi.org/10.1016/j.learninstruc.2024.101894).

[4] J.-F. Yu et al., “From MOOC to MAIC: Reimagine Online Teaching and Learning Through LLM-Driven Agents,” *Journal of Computer Science and Technology*, vol. 41, no. 1, pp. 394–414, 2026. [https://doi.org/10.1007/s11390-025-6000-0](https://doi.org/10.1007/s11390-025-6000-0).

[5] B. Zhao et al., “DeepTutor: Towards Agentic Personalized Tutoring,” arXiv preprint arXiv:2604.26962v3, 2026. [https://arxiv.org/abs/2604.26962v3](https://arxiv.org/abs/2604.26962v3).
