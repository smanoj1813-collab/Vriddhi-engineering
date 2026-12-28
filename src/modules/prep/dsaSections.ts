// src/modules/prep/dsaSections.ts
//
// DSA theory for the four placement-relevant languages. Every module is a
// full theory section (a shared, language-agnostic explanation) plus a short
// per-language implementation note. Modules are organised the same way the
// placement outline is: 15 modules, grouped per the spreadsheet structure.
//
// Theory content is hand-written, language-agnostic and reference-grade: no
// fabricated answer keys, no invented questions. Java/Python tracks omit the
// C/C++-only modules (pointers, storage classes) — the sheet itself labels
// that section "Not relevant for Java/Python".

export type DslLanguage = 'c' | 'cpp' | 'java' | 'python';

export const DSA_LANGUAGES: { id: DslLanguage; label: string; sub: string }[] = [
  { id: 'c', label: 'C', sub: 'C — pointers, arrays, bit math' },
  { id: 'cpp', label: 'C++', sub: 'C++ — STL, RAII, templates' },
  { id: 'java', label: 'Java', sub: 'Java — OOP, collections, generics' },
  { id: 'python', label: 'Python', sub: 'Python — dynamic, built-in collections' },
];

/** One DSA topic: a title and a shared, language-agnostic explanation. The
 * explanation is fuller theory — what the concept is, why it matters and a
 * worked shape — written in markdown and rendered with PrepMarkdown. */
export interface DslTopic {
  title: string;
  explanation: string;
}

export interface DslModule {
  id: string;
  monogram: string;
  title: string;
  blurb: string;
  /** Sheet topic list — each topic carries its own short explanation. */
  topics: DslTopic[];
  /** Shared theory — markdown, rendered with PrepMarkdown. */
  body: string;
  /** Per-language implementation note (plain text, rendered inside the expanded card). */
  notes: Record<DslLanguage, string>;
  /** Languages this module is relevant in. Hidden from the others. */
  languages: DslLanguage[];
}

export const DSA_MODULES: DslModule[] = [
  {
    id: 'pointers-storage',
    monogram: 'SP',
    title: "Storage classes & pointers",
    blurb: "Storage classes, pointers, pass-by-value/address/pointer — the C/C++-only foundation.",
    topics: [
      { title: "Storage Classes", explanation: `Storage class controls a variable's duration and visibility. \`auto\` lives for the lifetime of the block it is declared in and is the default for locals. \`static\` survives across calls — a local static keeps its value between invocations, and a file-scope static stays visible only inside its own translation unit. \`extern\` declares a variable that is defined in another translation unit, so several files can share one definition. \`register\` was a hint to keep the value in a CPU register rather than memory; compilers now ignore it, since they make that choice themselves. The practical takeaway: pick the storage class that matches the lifetime you need — block-local for scratch data, static for state that must outlive a call, extern for shared definitions.` },
      { title: "Pointers", explanation: `A pointer stores a memory address, not a value. Declare it as \`type *name\`; assign with \`&variable\` (the address of); dereference with \`*pointer\` to read or write the value at that address; and take an address with \`&\`. Because every variable lives at an address, pointers are how C/C++ reach into memory directly. The key mental model: the pointer holds where something is, while \`*pointer\` is the something. Every array in C/C++ is addressed by a pointer — \`arr\` is \`&arr[0]\`, and \`arr[i]\` is really \`*(arr + i)\`. Pointers are the foundation every other structure is built on.` },
      { title: "Pass by value using pointers", explanation: `Passing a pointer by value copies the pointer itself, not the data it points to. The callee can read the pointed-to data and modify it through the pointer, but it cannot reassign what the pointer variable points at — the copy and the caller's original pointer hold the same address, yet they are independent variables. This is the crucial distinction: the *pointer* is passed by value (a copy of the address), while the *data* at that address is shared and mutable. It is how C/C++ share and mutate data across function boundaries without giving the callee full control over the reference itself.` },
      { title: "Pass by reference using pointers", explanation: `Passing by reference passes the address through, so the callee can modify the caller's variable. In C this is done with a pointer: the caller passes \`&var\`, the callee dereferences it to write. In C++, \`int &r\` is an alias — a reference that is the variable itself, with cleaner syntax but the same effect. The point of the technique is call-by-reference behaviour: changes the callee makes are visible to the caller. In C, pointers are the only way to get true call-by-reference; in C++, references give the same result with a nicer, safer syntax.` },
      { title: "Double pointers", explanation: `A pointer to a pointer (\`int **p\`) holds the address of a pointer variable. It lets a function modify or reassign the pointer itself, not just the data it points to. The classic use is returning an allocated array from a function: the function allocates on the heap, updates the pointer through the double pointer, and the caller receives the new address. Because a single-level pointer copy cannot change the caller's pointer variable, the double pointer is the standard C idiom for handing back a dynamically-sized buffer. Think of it as a pointer that can reach one level deeper and rewrite what sits at the top level.` },
      { title: "How pointers are used in DSA", explanation: `Pointers are the connective tissue of every C/C++ data structure. Every linked list, tree and hash-table node is addressed by a pointer that chains to the next node. Every array is addressed by pointer arithmetic — \`*(a + i)\` and \`a[i]\` are interchangeable because array indexing is pointer arithmetic under the hood. Graphs and heaps are built from nodes that link through pointers, and dynamic structures grow and shrink by allocating and linking new nodes. Once you see that arrays are pointers and structures are chains of pointers, the whole C/C++ data-structure vocabulary falls into place.` },
    ],
    languages: ['c', 'cpp'],
    body: `# Storage classes & pointers

**What this covers.** The storage duration and scope rules that govern every variable in C and C++, and pointers — memory-address variables that make these languages the way they are. This is the Pre-DSA layer: arrays, strings and memory management are all pointers in disguise.

**Storage classes.**
- \`auto\` — automatic storage, scoped to the block; default for local variables.
- \`static\` — retains its value across calls; file-scope statics are visible only in their translation unit.
- \`extern\` — declares a variable defined in another translation unit.
- \`register\` — a *suggestion* to hold the variable in a CPU register; the compiler may ignore it.

**Pointers.** A pointer variable holds a memory address, not a value. \`int *p\` points at an \`int\`; \`p\` holds the address of that \`int\`. You dereference with \`*p\` (read or write the value) and take the address with \`&p\`. Because every variable lives at an address, arrays are essentially pointers: \`arr\` is \`&arr[0]\`, and \`arr[i]\` is \`*(arr + i)\`.

**Pass by value, by address and by pointer.**
- By value copies the value — the callee cannot change the caller's variable.
- By address/pointer passes the address — the callee can modify the caller's variable through the pointer.
- \`pass by reference\` in C++ (\`int &r\`) is an alias, not a copy — the same as an address variable with a nicer syntax.

**Double pointers** hold the address of a pointer variable (\`int **pp\`), letting a function return or modify the pointer itself — the canonical way to grow an array inside a function.

**How pointers are used in DSA.** Every linked structure (list nodes, tree nodes, hash table links) chains via pointers. Every array in C/C++ is addressed by pointer arithmetic, which is why \`*(a + i)\` and \`a[i]\` are interchangeable.`,
    notes: {
      c: 'C: a pointer is \`type *name\`; assign with \`&variable\`; dereference with \`*pointer\`; \`NULL\` marks a missing pointer. Memory is managed with \`malloc\`/\`free\` (or \`calloc\`/\`realloc\`) and every \`malloc\` must be \`free\`d.',
      cpp: 'C++: same syntax, but use \`std::unique_ptr\` / \`std::shared_ptr\` for owned heap memory instead of raw \`malloc\`/\`free\`. \`auto pointer\` and range-based \`for\` loops reduce the need to write pointer arithmetic by hand.',
      java: 'Not applicable — Java has no pointer types. Objects are referenced by their runtime identity, and there is no \`&var\` or \`*p\`.',
      python: 'Not applicable — Python has no pointer variables. Every name is a reference to an object; \`is\` checks identity, \`==\` checks equality.',
    },
  },
  {
    id: 'arrays-strings',
    monogram: 'AS',
    title: "Arrays & strings",
    blurb: "Arrays introduced, memory management, 2D/3D/n-D, strings — the shared foundation.",
    topics: [
      { title: "Arrays Introduction", explanation: `An array is one contiguous block of memory holding a fixed number of values of a single type. Because every element sits at a fixed offset from the start, indexing is \`O(1)\` — the cost of reading \`arr[i]\` does not grow with the size of the array. The size is part of the type, so an array cannot grow or shrink; if you need that, reach for a resizable container instead. This is the structure everything else is built on: strings are char arrays, matrices are arrays of rows, and the cache-friendly layout is why a scan over an array is so cheap.` },
      { title: "Memory Management in Arrays", explanation: `Where the block lives decides how it is managed. A stack array (\`int arr[n]\`) is allocated in the current stack frame: allocation is essentially free, but the size is fixed and the array is gone when the function returns. A heap array is allocated at runtime, so its size can depend on input, but in C/C++ it must be released explicitly (\`malloc\`/\`free\`, or \`calloc\`/\`realloc\` for resizing). Java and Python hide the heap behind \`new int[n]\` and list literals and let the garbage collector reclaim it. The trade-off is the whole point: stack arrays are fast and bounded, heap arrays are flexible and long-lived.` },
      { title: "2D Arrays", explanation: `A 2D array is an array of rows — a matrix. You address it with two indices, \`arr[i][j]\` (row i, column j). Under the hood the rows are laid out contiguously in memory, row after row (row-major order in C/C++/Java), which is why scanning a row is as cache-friendly as scanning a 1D array. 2D arrays model anything with a grid shape: tables, images, adjacency matrices and DP tables. Each row is itself an array, so the same indexing rules apply at every level.` },
      { title: "3D Arrays", explanation: `A 3D array is an array of 2D arrays — a cube of slices. You address it with three indices, \`arr[k][i][j]\`, where k selects the slice and i, j address within that slice. The pattern is the 2D one extended one level deeper: memory is the product of all three dimensions, laid out slice after slice. 3D arrays handle layered data — image channels, volumetric grids, or DP tables with an extra state dimension. The cost is the same fixed-size rule applied at every level.` },
      { title: "n-dimensional Arrays", explanation: `The same pattern extended to k indices: a k-dimensional grid where you address an element with \`arr[i1][i2]...[ik]\`. Memory grows as the product n1 × n2 × … × nk. In practice, beyond two or three dimensions, most implementations stop nesting and flatten the grid into a single 1D array, computing the index arithmetically — row-major, the flat index is i1 + i2·n1 + i3·n1·n2 + …. That flat form keeps one contiguous allocation and one \`O(1)\` access, at the cost of doing the index math yourself.` },
      { title: "Arrays Advantages", explanation: `Arrays earn their place in every language because of three properties. Random access is \`O(1)\` — reading any element costs the same. Memory is contiguous, so the hardware prefetcher and cache work in your favour and a linear scan runs at memory bandwidth. And the cost model is predictable: n elements cost \`O(n)\` space and \`O(1)\` per access, which makes the rest of algorithm analysis straightforward. The flip side is the fixed size — an array cannot grow or shrink, and inserting in the middle is \`O(n)\`.` },
      { title: "Strings", explanation: `A string is a sequence of characters. In C/C++ it is a char array terminated by a NUL byte; the array does not store its own length, so finding the end means scanning for the terminator. In Java and Python a string is a first-class immutable object that tracks its own length and offers a rich set of operations. The practical difference: in C/C++ you manage the array and its bounds, while in Java/Python the string manages itself — and because it is immutable, "changing" a string usually means building a new one.` },
      { title: "Concept of ASCII in Strings", explanation: `ASCII maps each character to a number from 0 to 127 — \`'A'\` is 65, \`'a'\` is 97, \`'0'\` is 48. Because a char in C/C++/Java is just a small integer, the character and its numeric code are the same value, so comparing or sorting characters is comparing bytes. This is why \`strcmp\` works byte by byte, and why you can do arithmetic on characters (\`s[0] - '0'\` turns a digit character into the number 0–9). The same idea underlies Unicode code points in Java/Python, where every character still has a numeric value.` },
      { title: "String Functions", explanation: `Every language ships a set of string operations. In C/C++ these are functions over the char array — \`strlen\` (length), \`strcpy\`/\`strcat\` (copy/append), \`strcmp\` (compare), \`strchr\`/\`strstr\` (search), \`atoi\` (convert to number) — and each needs a destination buffer large enough to hold the result. In Java, String has \`length\`, \`substring\`, \`indexOf\`, \`split\`. In Python, str has \`len\`, \`upper\`, \`split\`, \`join\`, \`count\`. The jobs are the same across languages; only the names and the buffer discipline differ.` },
      { title: "Arrays and Strings detailed comparison", explanation: `Arrays and strings are the same shape in C/C++ — a contiguous block of one type — and differ only in intent. An array holds fixed-size values of any type and knows nothing about its length; a string is a text sequence that, in C/C++, is a char array plus a NUL terminator, and in Java/Python is a separate immutable object type. Everything about indexing, traversal and bounds is shared; the difference is semantic (general data vs text) and, in managed languages, the immutability and self-describing length of the string object.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Arrays & strings

**What this covers.** The most basic mutable structure in every language: a single, contiguous slot of memory holding a fixed number of values. The second most common: strings — sequences of characters, often stored as arrays.

**Arrays.** The layout is one contiguous block of \`n\` elements, each element at a fixed offset from the start. That gives O(1) random access — the defining property of arrays — at the cost of a fixed size.
- \`2D arrays\` are arrays of rows — useful for matrices, grids, images and tables.
- \`3D arrays\` and \`n-dimensional arrays\` extend the same pattern — slices of layers of rows.

**Memory management.**
- Fixed-size stack arrays (\`int a[n]\`) — fast, bounded, the size is baked into the type.
- Dynamically-sized heap arrays — resizable at the cost of a \`malloc\`/\`free\` discipline.

**Advantages of arrays.**
- O(1) random access.
- Contiguous memory → good cache locality.
- Predictable, simple to reason about.

**Strings.**
- ASCII stores each character as one byte; a \`char\` is 8 bits on most modern systems.
- In C/C++ a string is a \`char\` array terminated by a NUL \`\\0\`.
- In Java, \`String\` is a first-class immutable object. In Python, \`str\` is an immutable, dynamically-sized sequence.

**Comparison — arrays vs strings.** Arrays hold fixed-size values of one type; strings are (in C/C++) a text array of exactly the same shape. Everything about them — indexing, traversal, bounds — is the same except the semantic intent.`,
    notes: {
      c: 'Arrays are \`int arr[size]\`; strings are \`char arr[size]\` terminated by \`\\0\`. No bounds checking — \`arr[i]\` with a bad \`i\` reads/writes anywhere. Use \`malloc\`/\`free\` for dynamic arrays; \`strlen\`/\`strcpy\`/\`strcmp\`/\`strcat\` for strings.',
      cpp: '\`std::array<T, N>\` for fixed-size, \`std::vector<T>\` for resizable; \`std::string\` for strings. Bounds checking is usually disabled in release builds — keep indexing correct.',
      java: 'Fixed \`int[] arr = new int[n]\` or resizable \`ArrayList<Integer>\`; strings are \`String\` objects (immutable). \`Arrays.sort()\`/\`Arrays.toString()\`; \`substring()\`/\`indexOf()\` for strings; bounds-checked access.',
      python: 'Lists are dynamic, zero-indexed, heterogeneous: \`arr = [1, 2, 3]\`. \`\`str\`\` is a dynamic sequence — \`len()\`, \`lst[i]\`, \`lst[::-1]\`, \`\`+\`\` and \`in\` for strings. Bounds-checked; no fixed size.',
    },
  },
  {
    id: 'time-complexity',
    monogram: 'TC',
    title: "Time complexity",
    blurb: "Analysis of the algorithm, order of growth, Big O/Omega/Theta, loops, recursion, space complexity.",
    topics: [
      { title: "Analysis of the Algorithm", explanation: `Count the operations a program performs as a function of the input size n, keep the highest-order term, and drop constants and lower-order terms. \`O(1)\` is constant time, \`O(log n)\` logarithmic, \`O(n)\` linear, \`O(n log n)\` log-linear, and \`O(n²)\` quadratic. The point is to ignore machine-specific details and compare algorithms by how they scale, so a constant factor or a small fixed-size loop does not change the answer. A worked example: a loop that runs n times and does a constant amount of work each time is \`O(n)\`, no matter how fast the machine is.` },
      { title: "Order of Growth", explanation: `The asymptotic behaviour of an algorithm as n approaches infinity — the rate at which its cost grows with the input. Big O describes this order of growth, which is why it ignores the small-n quirks of a real implementation: a constant-time loop over a small fixed array is still \`O(1)\`, even though the constant may be large. Understanding the order of growth lets you predict how an algorithm will behave on inputs far larger than you can test, and compare two approaches on their scaling rather than on a single run.` },
      { title: "Asymptotic Notations", explanation: `Three notations describe how a function bounds an algorithm's cost. \`O\` (big O) is an upper bound — the cost grows no faster than this. \`Ω\` (omega) is a lower bound — it grows at least this fast. \`Θ\` (theta) is a tight bound, used when the upper and lower bounds coincide. Studying the tight bound tells you when the best case and worst case match, which means the algorithm has a single well-defined growth rate rather than a range.` },
      { title: "Big O, Omega, and Theta Notation", explanation: `Big O gives an upper bound: the algorithm slows at most this fast, so it is the bound you use to guarantee a worst-case ceiling. Omega gives a lower bound: the algorithm grows at least this fast, describing the best case. Theta is a tight bound — the growth is exactly this rate, because the upper and lower bounds meet. The practical rule: quote big O when you care about the worst case, omega for the best case, and theta when the bound is tight and the growth rate is unambiguous.` },
      { title: "Time Complexity of various loops", explanation: `A single loop over n elements costs \`O(n)\` — it touches each element once. Nested loops cost \`O(n²)\` — each of the n iterations of the outer loop runs an inner loop of n. A loop that halves the search space each iteration, like binary search, runs \`O(log n)\` because the number of iterations is the number of times n can be divided by two. Recognising the loop structure lets you read off the time complexity directly: one loop linear, nested quadratic, halving logarithmic.` },
      { title: "Time Complexity of recursive loops", explanation: `Each recursive level adds some work, and the total depends on how many branches the recursion makes. A recursion with a single branch that shrinks n by one each call runs \`O(n)\` — n levels, constant work per level. A two-branch recursion like naive Fibonacci calls itself twice per level, giving \`O(2^n)\` — the work doubles at every level. The branching factor is the key: single-branch recursion is linear in depth, while multi-branch recursion grows exponentially unless you memoise.` },
      { title: "Space Complexity", explanation: `Space complexity measures the extra memory an algorithm uses as n grows — the recursion stack, temporary arrays, and copied elements. An array of n elements costs \`O(n)\` space. A stable sort that copies the array needs \`O(n)\` extra, while an in-place sort needs only \`O(1)\` extra beyond the input. Recursion adds \`O(depth)\` for the stack. Counting space alongside time tells you the full cost of an algorithm, especially when memory is the scarce resource rather than time.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Time complexity

**What it is.** A way to compare how an algorithm scales: not by wall-clock time on one machine, but by how the number of operations grows with the input size \`n\`.

**Analysis of the algorithm.** Count the operations as a function of \`n\`, keep the highest-order term and drop constants. \`O(1)\` — constant; \`O(log n)\` — logarithmic; \`O(n)\` — linear; \`O(n log n)\` — log-linear; \`O(n²)\` — quadratic; \`O(2ⁿ)\` — exponential.

**Order of growth.** The asymptotic behaviour the algorithm follows as \`n → ∞\` — which is why Big O ignores the small-\`n\` quirks of a real implementation.

**Asymptotic notations.**
- \`O\` (big O) — an upper bound; the best-fit slowest case.
- \`Ω\` (omega) — a lower bound; best case.
- \`Θ\` (theta) — when upper and lower bounds coincide, the true growth rate.

**Time complexity of loops.**
- A \`for\` over \`n\` items — \`O(n)\`.
- Nested loops — \`O(n²)\`. Logarithmic loops (binary search, divide and conquer) — \`O(log n)\`.

**Recursive loops.** The same idea for recursion — each level adds a constant (or near-constant) amount of work, so the total is \`O(n)\`, \`O(n log n)\` or \`O(2^n)\` depending on the branching.

**Space complexity.** How much extra memory the algorithm uses as \`n\` grows — recursion stack \`O(n)\`, arrays \`O(n)\`, sorting \`O(n)\` or \`O(1)\` extra depending on stability.`,
    notes: {
      c: 'Big O is language-agnostic; C arrays give \`O(1)\` access and deterministic memory, and loops are all explicit.',
      cpp: 'Same; \`std::sort\` is \`O(n log n)\` with \`O(log n)\` extra memory, and \`std::vector\` is \`O(1)\` amortised for access.',
      java: 'Same; \`ArrayList\` gives \`O(1)\` amortised access, \`Arrays.sort\` is \`O(n log n)\` with \`O(n)\` extra memory, \`TreeMap\`/\`TreeSet\` are \`O(log n)\`.',
      python: 'Same; list \`O(1)\` access, \`\`sorted()\`\`/\`\`list.sort()\`\` are \`O(n log n)\`, dict \`O(1)\` average for \`\`in\`\` and lookup.',
    },
  },
  {
    id: 'recursion',
    monogram: 'RC',
    title: "Recursion",
    blurb: "Building block, PMI, power using recursion, Fibonacci series, first and last occurrence.",
    topics: [
      { title: "Building Block of Recursion", explanation: `Every recursive function has three parts. A base case gives the answer directly for the smallest input, stopping the recursion. A recursive case calls the function again with a strictly smaller sub-problem. Result assembly combines the recursive call's answer with the work done at the current level. A worked shape: factorial's base case is \`factorial(0) = 1\`, its recursive case is \`n * factorial(n-1)\`, and the assembly is the multiplication. Without a base case the recursion never stops and the stack overflows.` },
      { title: "Recursion and PMI", explanation: `Recursion works by breaking a problem into strictly smaller sub-problems until it reaches the base case — every call must reduce the input so the sequence of calls is finite. PMI (in this context, the recursive pattern \`f(n) = f(n-1) + ...\`) captures that: the function's value at n depends on its value at a smaller input. The reduction is what guarantees termination; if a call does not make the input strictly smaller, you get infinite recursion. The discipline is the same for any recurrence — express the answer in terms of a smaller case, then anchor it with a base case.` },
      { title: "Power using Recursion", explanation: `Compute \`a^n\` recursively: the base case is \`a^0 = 1\`, and the recursive step is \`a * a^(n-1)\`. Naively this is \`O(n)\` because it makes n multiplications. But by memoising or using the squaring trick — \`a^n = (a^(n/2))^2\` for even n, with a single \`a\` for odd — you reach \`O(log n)\`: each level halves n. The recursion turns a problem that looks linear into a logarithmic one by reusing sub-results.` },
      { title: "Fibonacci Series", explanation: `The Fibonacci sequence is \`F(0) = 0\`, \`F(1) = 1\`, \`F(n) = F(n-1) + F(n-2)\`. Written as plain recursion it recomputes the same sub-problems exponentially, costing \`O(2^n)\` — the classic example of naive recursion blowing up. Memoisation stores each computed value so it is calculated once, dropping the cost to \`O(n)\` with \`O(n)\` space. The Fibonacci recurrence is the standard illustration of why memoisation matters: the same work is repeated needlessly without it.` },
      { title: "First Occurrence in an Array", explanation: `Find the first index where a target appears by walking the array and returning immediately on the first match. Recursively, you check the current element; if it matches, return its index, otherwise recurse on the rest. Either way the cost is \`O(n)\` — every element is visited at most once — with the recursion adding only the visit cost and no extra asymptotic work. It is the simplest search and the template for any "first match" traversal: scan in order, stop at the first hit.` },
      { title: "Last Occurrences in an Array", explanation: `Find the last index where a target appears by walking the whole array and keeping the most recent matching index. Recursively, you recurse through the array and carry forward the last index seen; once the walk completes, that index is the answer. Like first occurrence, the cost is \`O(n)\` — you cannot know it is the last without checking the rest — and the recursion only adds the visit cost. The difference from first occurrence is simply that you do not stop early; you track the last match instead.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Recursion

**What it is.** A function that calls itself — the simplest elegant tool for problems whose solution can be broken into smaller versions of the same problem.

**Building block.** Every recursive problem has three parts:
1. **Base case** — the one where the answer is known (or trivially given). Without a base case the stack overflows.
2. **Recursive case** — the function calls itself with a strictly smaller sub-problem.
3. **Result assembly** — the answer combines the recursive result with the current level's work.

**PMI — Pull-Modulus-Insert?** No — PMI here denotes the common function pattern \`f(n) = f(n-1) + f(n-2)\` — the recurrence of a problem decomposed into its sub-problems.

**Power using recursion.** \`a^n\` is \`a\` times \`a^(n-1)\`; with memoising or \`x^(n/2)\` squaring, you reach \`O(log n)\`.

**Fibonacci series.** \`F(0) = 0\`, \`F(1) = 1\`, \`F(n) = F(n-1) + F(n-2)\`. Naive recursion is \`O(2^n)\`; with memoisation it drops to \`O(n)\`.

**First / last occurrence.** Walk the array, tracking the index where the element must either be found for the first time (return immediately) or already be present (return the last one). Both are \`O(n)\` — the recursion only adds the visit cost.

**Common traps.** Infinite recursion (missing or wrong base case), excessive recursion depth (Python's limit is 1000 by default), and re-computing the same sub-problem exponentially often.`,
    notes: {
      c: 'Recursion uses the call stack; watch stack overflow on deep inputs. Pass by pointer to share a one-cell state across recursive calls.',
      cpp: 'Same; \`noexcept\` functions and \`auto\` return types keep the recursion tidy.',
      java: 'Deep recursion risks \`StackOverflowError\`; Java has no \`\`\`constexpr\` for this — memoise with a \`Map\` or use an iterative loop.',
      python: 'Recursion is the natural tool; \`sys.setrecursionlimit()\` raises the default 1000\`; \`@functools.lru_cache(maxsize=None)\` memoises Fibonacci instantly.',
    },
  },
  {
    id: 'searching-sorting',
    monogram: 'SS',
    title: "Searching and sorting",
    blurb: "How search works, linear vs binary search, bubble/insertion/quick/merge/selection sorts.",
    topics: [
      { title: "How Search works?", explanation: `A search answers the question "does this target exist in this range?" by narrowing the candidates until none remain. The algorithm you pick depends on how the data is laid out and whether it is sorted. An unsorted collection leaves no shortcut — you must consider every element. A sorted collection lets you discard whole ranges that cannot contain the target. The mental model is a decision process over a range, and the layout determines how aggressively you can prune it.` },
      { title: "Analysis and Intuition behind search algorithms", explanation: `Linear search checks every element, costing \`O(n)\` because no assumptions about order allow pruning. Binary search discards the half that cannot contain the target, costing \`O(log n)\` — but only when the array is already sorted. The precondition is the real cost: sorting first costs \`O(n log n)\`, so binary search pays off only when you search many times over the same sorted data. The intuition: the more order you have, the more you can throw away at each step, and the faster the search.` },
      { title: "Linear Search", explanation: `Check every element from start to finish and return the first match, or a miss if none is found. It costs \`O(n)\` time and \`O(1)\` extra space, and works on any layout — sorted or unsorted, array or list. It is the simplest correct answer and the baseline against which faster searches are measured. When the data is small or unsorted, or you expect to find the target early, linear search is often the right choice despite its linear worst case.` },
      { title: "Binary Search", explanation: `On a sorted array, keep the midpoint and compare it with the target; if the target is smaller, discard the right half, if larger discard the left half, and repeat on the remaining half. Each step halves the search range, so the cost is \`O(log n)\` time and \`O(1)\` space. The hard part is the precondition: the array must already be sorted, or the halving logic is invalid. Binary search is the model for any "halve the range" algorithm and underlies many divide-and-conquer techniques.` },
      { title: "Bubble Sort", explanation: `Repeatedly compare adjacent elements and swap them if they are out of order, so the largest element "bubbles" to the end on each pass. It costs \`O(n²)\` time — n passes of up to n comparisons — uses \`O(1)\` extra space, is stable, and sorts in place. It is mostly pedagogical: the repeated full passes make it slow on all but the smallest inputs, and faster algorithms dominate in practice. Its value is as the simplest illustration of how a sort works.` },
      { title: "Insertion Sort", explanation: `Build the sorted result one element at a time: take the next element and shift larger elements up until the correct sorted position is found, then insert it there. It costs \`O(n²)\` in the worst case, is stable, and sorts in place. Its strength is near-sorted data — when most elements are already close to their final positions, each insertion shifts very little, making it very fast in practice. It is the go-to for small or nearly-sorted arrays.` },
      { title: "Quick Sort", explanation: `Pick a pivot, partition the array so elements smaller than the pivot are on the left and larger on the right, then recursively sort both sides. Averaged over pivot choices it costs \`O(n log n)\`, but a bad pivot (e.g. the smallest or largest element) gives \`O(n²)\` worst case. It sorts in place with little extra memory but is not stable. Quick sort's average-case speed and in-place behaviour make it the default general-purpose sort in many libraries.` },
      { title: "Merge Sort", explanation: `Divide the array in half, recursively sort each half, then merge the two sorted halves into one. It costs \`O(n log n)\` in all cases, is stable, and needs \`O(n)\` extra memory for the merge buffer. Because its worst case is the same as its average case, merge sort is the reliable choice when you need guaranteed log-linear performance and stability, at the price of the extra merge memory.` },
      { title: "Selection Sort", explanation: `Repeatedly select the smallest (or largest) remaining element and move it to its correct position at the front of the unsorted part. Each pass selects one element and does one swap, so it costs \`O(n²)\` time regardless of input and sorts in place. It makes the fewest swaps of any simple sort — at most n — but its quadratic time makes it slow on large inputs. It is useful to know for its simplicity and its minimal swap count, not for speed.` },
      { title: "Competitive Analysis of above algorithms", explanation: `Quick sort wins on average speed and in-place behaviour, making it the usual general-purpose choice. Merge sort wins on stability and a guaranteed \`O(n log n)\` worst case, so it is preferred when stability or predictable performance matters. Insertion sort wins on tiny or nearly-sorted data, where its shifting cost is minimal. Bubble sort is rarely used in practice because its quadratic cost and repeated passes are dominated by the others. The right sort is the one whose strengths match the data and the requirements.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Searching and sorting

**How search works.** A search is a question-and-check loop that narrows a range down to a candidate. The algorithm chosen depends on what the data looks like.

**Linear search.** Check every element — \`O(n)\`, \`O(1)\` in memory. Works on any layout; no assumptions of order.

**Binary search.** On a *sorted* array, keep the midpoint and discard the half you cannot be in — \`O(log n)\`. The precondition is the hard part: the array must already be sorted.

**Sorting algorithms.**
- **Bubble sort** — adjacent swaps, \`O(n²)\`, stable, in-place.
- **Insertion sort** — move each element into its sorted position; \`O(n²)\`, stable, in-place; very fast on nearly-sorted data.
- **Selection sort** — pick the smallest/largest, move it; \`O(n²)\`, stable-ish, in-place.
- **Merge sort** — divide in half, sort halves, merge; \`O(n log n)\`, stable, needs \`O(n)\` extra memory.
- **Quick sort** — pick a pivot, partition, recursively sort; \`O(n log n)\` average / \`O(n²)\` worst, not stable, in-place.

**Competitive analysis.** Merge sort wins on sortedness and stability; quick sort wins on average speed; insertion sort wins on tiny/near-sorted; bubble is mostly pedagogical.`,
    notes: {
      c: 'Sorting in C is \`qsort\` — comparator-based, \`O(n log n)\`, in-place. Binary search is \`O(log n)\` on a sorted array.',
      cpp: '\`std::sort\` (merge/quick mixed), \`std::stable_sort\` (merge sort), \`std::lower_bound\` / \`std::binary_search\` on sorted ranges.',
      java: '\`Arrays.sort\` / \`Collections.sort\` (Tim\'s / quick-ish hybrid, \`O(n log n)\`), \`Arrays.binarySearch\`. Java collections have their own \`TreeSet\` / \`TreeMap\` for sorted order.',
      python: '\`sorted\` returns a new list (stable), \`list.sort\` sorts in place — both \`O(n log n)\` Tim\u2019s sort. \`bisect\` / \`bisect.insort\` for sorted insertion.',
    },
  },
  {
    id: 'stacks',
    monogram: 'SK',
    title: "Stacks",
    blurb: "Introduction, applications, stack using arrays, balanced parentheses, infix to postfix/prefix.",
    topics: [
      { title: "Stacks Introduction", explanation: `A stack is a last-in-first-out (LIFO) sequence. You push elements onto the top, pop them off the top, peek at the top without removing it, and test whether it is empty. The defining rule is that the last thing put in is the first thing taken out — the opposite of a queue. This reversal is exactly what makes a stack the natural tool for undo history, call frames, and nested structures, where you always want to deal with the most recently added item first.` },
      { title: "Applications of Stack and Default Return Types", explanation: `Stacks drive balanced parentheses checking, infix-to-postfix/prefix conversion, backtracking and DFS, and the function call history itself. peek (or top) returns the top value without removing it; pop removes and returns the top. These two operations are the whole interface, and the default return types make the model concrete: you always interact with the top, never the middle or bottom. Because the interface is so small, the same stack structure serves all these very different jobs.` },
      { title: "Stack using Arrays", explanation: `Implement a stack on a fixed-size array by keeping a top index. push increments the top index and writes the value there; pop returns the value at the top index and decrements it. Both operations are \`O(1)\` — just an index change and an assignment. The fixed size bounds the stack; when the top index reaches the array's end the stack is full. This is the simplest concrete stack and the template for understanding how the LIFO discipline maps onto memory.` },
      { title: "Stack Implementation", explanation: `A stack can be built three ways. An array-based stack uses a top index for \`O(1)\` push/pop. The built-in stack of each language's standard library (C++ STL, Java collections, Python's list) provides the same operations ready-made. A linked-list stack keeps a head pointer and links to the next element, also giving \`O(1)\` push/pop at the head. All three provide the same push/pop/peek interface in \`O(1)\` — the choice is about fixed size, resizing, and how much you want to manage yourself.` },
      { title: "Balanced Parentheses Problem", explanation: `Use a stack to check that brackets are balanced: push every opening bracket \`(\`, \`[\`, \`{\` onto the stack, and on a closing bracket pop the top and check it is the matching opening type. A mismatch, or a pop when the stack is empty, means the expression is unbalanced; at the end the stack must also be empty. The stack works because a closing bracket must match the most recent unmatched opening bracket — exactly the LIFO rule. This is the canonical stack application and the clearest illustration of its discipline.` },
      { title: "Infix to PostFix", explanation: `Convert an infix expression to postfix by scanning left to right and using a stack of operators. Operands go straight to the output. When you meet an operator, pop from the stack while the operator at the top has greater or equal precedence, then push the new operator. After the scan, pop the remaining operators. The output is postfix — operators follow their operands — which can then be evaluated with a stack. The stack holds operators in priority order, mirroring how the expression should be grouped.` },
      { title: "Infix to PreFix", explanation: `Convert infix to prefix by reversing the expression, swapping each opening bracket for its closing counterpart, running the infix-to-postfix conversion, then reversing the result. The reversal makes the scan go right-to-left while the postfix logic stays the same, and the final reverse puts the operators before their operands as prefix notation requires. The trick is that prefix is postfix read from the other direction, so the same stack machinery converts between them with a reversal on each side.` },
      { title: "Inbuilt Stack Implementation in (C++ STL, Java, Python)", explanation: `C++ offers \`std::stack\` in the STL, with push, pop, top, empty and size. Java's \`Stack\` class exists but is legacy; the recommended choice is the \`Deque\` interface, implemented by \`ArrayDeque\`, which supports stack operations efficiently. Python's built-in \`list\` is a stack — \`append\` pushes, \`pop\` removes the last element, and \`[-1]\` peeks. In every language the built-in gives the same \`O(1)\` LIFO operations, so you rarely need to implement a stack yourself unless you need a custom size or bounds behaviour.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Stacks

**What it is.** A last-in-first-out (LIFO) sequence — \`push\`, \`pop\`, \`peek\`, \`isEmpty\`. The whole concept is "the last thing you put in is the first thing you take out".

**Applications.**
- Balanced parentheses — push \`(\` and \`[\`, pop matching \`)\`/\`]\`; mismatch = unbalanced.
- Infix to postfix/prefix conversion — a stack of operators, a queue of operands.
- Backtracking and DFS — a stack holds the path you have taken.
- Function call history — every function call pushes a frame; \`return\` pops it.

**Default return types.**
- \`peek\`/\`top\` — the value at the top without removing it.
- \`pop\` — removes and returns the top.

**Implementation with arrays.**\n\`push\` increments a \`top\` index and assigns \`arr[top]\`; \`pop\` returns \`arr[top]\` and decrements \`top\`. Fixed size = fixed stack.

**Inbuilt stack implementation in C++ STL, Java, Python.**
- C/C++ — arrays or \`std::stack\`.
- Java — \`Stack\` (deprecated for new code); \`Deque<E>\`/\`ArrayDeque<E>\` for real use.
- Python — \`list\` with \`append\`/\`pop\`.`,
    notes: {
      c: 'Array-based: \`top\` index + \`arr[n]\`; \`push\`/\`pop\` are O(1). Watch index underflow.',
      cpp: '\`#include <stack>\`, \`std::stack<T>\`; \`push\`/\`pop\`/\`top\`/\`empty\`/\`size\`.',
      java: '\`Deque<E>\` / \`ArrayDeque<E>\` for \`push\`/\`pop\`/\`peek\`. \`Stack\` exists but is legacy style — prefer \`Deque\`.',
      python: 'A list is a stack: \`append\` pushes, \`pop\` removes the last element, \`[-1]\` peeks, \`len()\` and truthiness test empty.',
    },
  },
  {
    id: 'queues',
    monogram: 'QU',
    title: "Queues",
    blurb: "Application, implementation, limitations, circular queues, inbuilt implementations.",
    topics: [
      { title: "Queues Application and Introduction", explanation: `A queue is a first-in-first-out (FIFO) sequence: you enqueue at the back and dequeue from the front. The first element added is the first to leave, the opposite of a stack. This ordering makes a queue the natural model for scheduling (print jobs, task queues), the BFS frontier of nodes to explore, and buffering of streams and packets. The model is simple and the discipline — strict FIFO — is what makes it useful whenever order of processing must match order of arrival.` },
      { title: "Queues implementation", explanation: `Implement a queue either as an array with front and rear indices, or as a linked list with head and tail pointers. With indices, enqueue writes at the rear and advances it; dequeue reads at the front and advances it — both \`O(1)\`. With a linked list, enqueue links at the tail and dequeue unlinks from the head — also \`O(1)\` because you keep pointers to both ends. The two implementations differ in whether the size is fixed (array) or grows (linked list), but the FIFO operations and their cost are the same.` },
      { title: "Limitations with Queues", explanation: `A plain array-based queue runs out of space even when the array is only partially full. As elements are dequeued from the front, the front index moves toward the end, but it cannot wrap back to 0 — the space at the beginning is wasted. After enough dequeues, the rear index reaches the end of the array and the queue reports full, even though most of the array is empty. This fragmentation is the flaw that circular queues are designed to fix.` },
      { title: "Circular Queues Introduction", explanation: `A circular queue fixes the array-queue limitation by wrapping the front and rear indices around the array with a modulo. Instead of the rear running off the end and the front being stuck at 0, both indices wind around: the rear wraps back to the start once it reaches the end, and the front follows. The array is treated as a ring, so no space is wasted at the front. This turns the wasted-space problem into a single contiguous buffer that reuses every slot.` },
      { title: "Circular Queues Implementation", explanation: `Track front and rear modulo the array size n. The queue is empty when front equals rear. It is full when the rear, advancing by one modulo n, would land on front — so one slot is kept as a sentinel to distinguish full from empty. Enqueue writes at the rear and advances \`rear = (rear + 1) % n\`; dequeue reads at the front and advances \`front = (front + 1) % n\`. Both remain \`O(1)\`, and the modulo arithmetic is the only addition over a plain array queue.` },
      { title: "Inbuilt Queues Implementation in (C++ STL, Java, Python)", explanation: `C++ provides \`std::queue\` in the STL with push, pop, front, back, empty and size. Java offers the \`Queue\` interface, implemented by \`ArrayDeque\` for efficient in-memory use. Python's \`collections.deque\` is the right choice: \`append\` enqueues at the right and \`popleft\` dequeues from the left, both \`O(1)\`. Each language's built-in gives you a proper FIFO with constant-time operations, so you reach for the library rather than hand-rolling one.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Queues

**What it is.** A first-in-first-out (FIFO) sequence — \`enqueue\` (push to the back), \`dequeue\` (remove from the front), \`front\`, \`rear\`.

**Applications.**
- Scheduling — print jobs, task queues.
- BFS — the frontier of nodes to explore.
- Buffering — streams, audio/video, network packets.

**Implementation.**
- Array-based — track \`front\` and \`rear\` indices; \`dequeue\` from the front.
- Linked-list — \`enqueue\` at the tail, \`dequeue\` from the head.

**Limitations of a plain array queue.** Once items are dequeued from the front, the front index cannot wind back past 0 — the queue runs out of space even though the array is partially empty.

**Circular queues.** Fix the failure by wrapping the indices modulo the array size — \`rear\` never runs off the end; \`front\` and \`rear\` wind around the array.

**Inbuilt implementation in C++ STL, Java, Python.**
- C++ — \`std::queue\`.
- Java — \`Queue\` interface; \`ArrayDeque\` for in-memory.
- Python — \`collections.deque\`.`,
    notes: {
      c: 'Array-based queue with \`front\`/\`rear\` indices; \`rear\` and \`front\` wrap with \`(rear + 1) % n\` for circular. Watch index wrap at the boundary.',
      cpp: '\`#include <queue>\`, \`std::queue<T>\` — \`push\`/\`pop\`/\`front\`/\`back\`/\`empty\`/\`size\`.',
      java: '\`Queue<E>\` — \`add\`/\`remove\`/\`peek\`/\`offer\`/\`poll\`/\`element\`/\`isEmpty\`. \`ArrayDeque\` for a queue-that-actually-works.',
      python: '\`from collections import deque\`; \`append\` enqueues at the right, \`popleft\` dequeues from the left — \`O(1)\` both.',
    },
  },
  {
    id: 'linked-list',
    monogram: 'LL',
    title: "Linked list",
    blurb: "Introduction, advantages/disadvantages, insertion/deletion, doubly, circular — the linked sequel to arrays.",
    topics: [
      { title: "Introduction", explanation: `A linked list is a sequence of nodes, each holding data and a pointer (or reference) to the next node — \`head → n → n → n\`. Unlike an array, the elements need not be contiguous in memory; they are linked by pointers. This makes it the natural choice when insertions and deletions matter, because you can splice a node in or out by changing a couple of pointers without shifting the rest of the data. It is the linked counterpart to the array, trading random access for flexible restructuring.` },
      { title: "Advantages of Linked Lists", explanation: `The two main advantages are \`O(1)\` insertion and deletion at the head, and no fixed size — the list grows as needed by allocating new nodes. Because a node only needs to know its successor, inserting at the head is just creating a node and repointing the head, with no shifting of other elements. Memory is allocated dynamically, so the list is not bounded by a compile-time size. These make the linked list the go-to structure when you frequently add and remove elements at the ends.` },
      { title: "Disadvantages of Linked Lists", explanation: `The trade-off is that a linked list has no random access — reaching the i-th node means following i pointers, which costs \`O(n)\`. Each node also carries the overhead of a pointer (or two, in a doubly linked list), so memory per element is higher than an array. There is no contiguous block, so a scan is less cache-friendly than an array scan. The structure gives up the array's \`O(1)\` indexed access and compact memory in exchange for cheap insertion and deletion.` },
      { title: "Insertion in Linked Lists", explanation: `Insertion depends on where it happens. At the head, create the new node, point its next at the current head, and make it the new head — \`O(1)\`. At the tail, walk to the end (\`O(n)\`) and link the new node there. In the middle, walk to the position (\`O(n)\`), then splice the new node in by repointing the predecessor and successor. The cost is \`O(1)\` at the head and \`O(n)\` elsewhere, because finding the insertion point requires a walk unless you hold a direct pointer to it.` },
      { title: "Insertion in Linked Lists using Class methods", explanation: `Encapsulate the pointer discipline inside a \`ListNode\` class with \`insert\` and \`delete\` methods. The class manages the next (and prev) pointers internally, so callers invoke \`insert(index, value)\` without touching raw pointers. This hides the fiddly linking logic, makes the code reusable, and lets the caller reason about the list by its operations rather than by memory layout. It is the standard way to make a linked list safe and usable: the class owns the pointers, the caller owns the intent.` },
      { title: "Deletion in Linked Lists", explanation: `To delete a node, redirect the previous node's reference to skip it — \`prev->next = node->next\` — so the node is unlinked from the chain. At the head, simply update the head pointer to the next node. Walking to the node costs \`O(n)\`, but once you are there the unlink is \`O(1)\`; deletion at the head is \`O(1)\` with no walk. Freeing the node's memory (in C/C++) completes the deletion. The cost is dominated by the walk, matching insertion.` },
      { title: "Doubly Linked Lists", explanation: `Each node points to both the next and the previous node, so traversal can go in either direction. The benefit is \`O(1)\` insertion and deletion at the tail as well as the head — you can reach and update the previous node directly. The cost is two pointers per node instead of one, so memory overhead doubles. The trade-off is clear: a doubly linked list buys bidirectional access and fast tail operations at the price of extra pointer storage.` },
      { title: "Circular Linked Lists", explanation: `In a circular linked list, the last node's pointer wraps back to the head instead of terminating, forming a ring. Every node is reachable from every other node, and you can traverse the whole list starting from any point without a null terminator. This makes it a natural fit for round-robin scheduling, where you cycle through a fixed set of items repeatedly. The loop removes the concept of a "last" node and turns the list into a continuous cycle.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Linked list

**What it is.** A sequence built from nodes, each holding data and a pointer/reference to the next node — \`head → n → n → n\`. The structure replaces arrays when insertions and deletions matter.

**Advantages.**
- O(1) insertion/deletion at the head.
- No fixed size — grows as needed.

**Disadvantages.**
- No random access — finding the \`i\`th node is \`O(n)\`.
- Extra memory per node for the pointer/reference.

**Insertion and deletion.**
- At the head — update \`head\`, free the old pointer, insert.
- At the tail — walk to the end (\`O(n)\`) and link.
- In the middle — walk to the right position, splice.
- In class methods — hide the pointer discipline inside a \`ListNode\` class with \`insert\`/\`delete\` methods.

**Doubly linked lists.** Each node points to both the next and the previous — \`O(1)\` tail insertion/deletion.

**Circular linked lists.** The last node links back to the head — every node reachable from every node.`,
    notes: {
      c: 'Manual node \`struct\`, \`malloc\`/\`free\` discipline, \`head\` as the only root — no automatic memory management.',
      cpp: '\`struct Node { T data; Node* next; Node* prev; };\` — same idea with RAII helpers or \`std::unique_ptr\`.',
      java: 'Manual \`Node\` class with \`next\` / \`prev\` references; GC manages memory — no \`free\`.',
      python: 'No built-in linked list — a \`Node\` class with \`next\` / \`prev\` references, or \`collections.deque\` for O(1) both ends.',
    },
  },
  {
    id: 'trees',
    monogram: 'TR',
    title: "Trees",
    blurb: "Introduction, MCQ concepts, height/depth, traversals (pre/post/in/level/spiral), size, LCA.",
    topics: [
      { title: "Introduction", explanation: `A tree is a hierarchical structure: a root node with children, each of which may have its own children, recursively. Every node has at most one parent, and the root has none. This parent-child relation organises data by levels rather than by sequence, which is what makes trees the right structure for hierarchies, orderings, and branching decisions. The recursive shape — a tree is a node plus subtrees — is the key to how most tree algorithms are written.` },
      { title: "Popular MCQ Concepts on Trees", explanation: `Tree questions hinge on a small set of distinctions. A binary tree restricts each node to at most two children, while an n-ary tree allows any number. Height is the longest path from a node to a leaf; depth is the distance from the root. A full tree has every node with 0 or 2 children, a complete tree is filled left-to-right with all levels full except possibly the last, and a perfect tree is full and complete. Knowing these definitions lets you read off properties like node count and height from a given shape.` },
      { title: "Height/Depth of a Tree", explanation: `Height is the length of the longest path from a node down to a leaf; depth is the distance from the root down to a node. The root's depth is 0 and the root's height is the tree's height. Height and depth are related but distinct — depth is measured from the top, height from the bottom. For a balanced tree the height is \`O(log n)\`; for a degenerate (linked-list-shaped) tree the height is \`O(n)\`, which is exactly what balanced structures try to avoid.` },
      { title: "Various Types of Trees", explanation: `Each tree type is defined by a structural invariant. A binary tree caps children at two; an n-ary tree allows more. A binary search tree orders keys so the left subtree is smaller and the right is larger. A complete tree fills levels left-to-right; a full tree has 0 or 2 children per node; a perfect tree is both full and complete. Heaps satisfy the heap property, and tries branch on characters. The invariant is what each type is for — ordering, balancing, prefix lookup, or priority.` },
      { title: "Taking a tree as input and printing", explanation: `The most common way to read a tree is level-by-level, BFS-style: the input lists nodes in level order, using a sentinel (often \`null\`) for absent children. You reconstruct the tree by assigning each listed value to the next node in a queue. To print a tree, you can use any traversal — a recursive pre-order prints the structure clearly, and a level-order print mirrors the input format. The input convention and the print traversal are two sides of the same level-order representation.` },
      { title: "Tree traversals", explanation: `Tree traversals define the order in which nodes are visited. PreOrder visits root, then left, then right. PostOrder visits left, then right, then root. InOrder visits left, then root, then right. Level Order does a BFS, visiting nodes level by level. Spiral Level Order is level order where the direction alternates each level. Each order serves a purpose: PreOrder for copying, PostOrder for deletion, InOrder for sorted output in a BST, Level Order for breadth.` },
      { title: "Destructor for tree node class", explanation: `Every recursive tree needs a destructor to free its nodes, otherwise the memory leaks. The destructor recursively deletes the left and right subtrees before freeing the node itself — a PostOrder deletion that ensures children are freed before their parent. Without it, allocating a tree and letting it go out of scope (in C/C++) leaves every node's memory stranded. The destructor is the mirror of the recursive construction: build down with recursion, free up with recursion.` },
      { title: "PreOrder", explanation: `PreOrder traversal visits the root first, then recursively the left subtree, then the right subtree (root, left, right). Because the root is visited before its children, PreOrder is the natural order for copying a tree — each node is processed before the subtrees that depend on it — and for serialising the tree's structure. A PreOrder print lists the root before any of its descendants, which makes the hierarchy easy to read from the output.` },
      { title: "PostOrder", explanation: `PostOrder traversal visits the left subtree, then the right subtree, then the root (left, right, root). Because children are processed before their parent, PostOrder is the order for deleting or freeing a tree — you free the leaves first and work up, so no node is freed while its children still reference it. It is also used to compute subtree sizes or sums, where each node's value depends on its children's computed values.` },
      { title: "InOrder", explanation: `InOrder traversal visits the left subtree, then the root, then the right subtree (left, root, right). In a binary search tree this order yields the keys in sorted ascending order, because every left subtree is smaller and every right subtree is larger. That property makes InOrder the standard way to print a BST in sorted order, to collect its keys, or to verify that the ordering invariant holds. It is the traversal that exposes the BST's ordering.` },
      { title: "Level Order Traversal", explanation: `Level order traversal is a breadth-first walk: visit all nodes at depth 0, then depth 1, then depth 2, and so on, using a queue to hold the frontier. Starting from the root, you enqueue its children, dequeue and process a node, and enqueue its children, so nodes are visited in order of distance from the root. It is the standard way to print a tree level by level and to compute its height, since each queue level corresponds to a tree level.` },
      { title: "Spiral level Traversal", explanation: `Spiral level traversal is a level-order walk where the direction of traversal alternates by level: one level is read left-to-right, the next right-to-left, and so on. You still process the tree level by level with a queue, but you reverse the order of nodes at every other level when collecting the output. The result is a zig-zag pattern that snakes through the tree. It is a common interview variant of level order, testing whether you can control traversal direction within the BFS structure.` },
      { title: "Finding the size of a tree", explanation: `The size of a tree is its total number of nodes. Recursively, \`size(node) = size(left) + size(right) + 1\` — the node itself plus the sizes of both subtrees, with a base case of 0 for an empty node. Iteratively, every node visited adds one to a running counter. Either way the cost is \`O(n)\` because every node is counted exactly once. The recursion is the cleanest formulation and the basis for many other tree statistics.` },
      { title: "LCA Approach", explanation: `The lowest common ancestor (LCA) of two nodes is the deepest node that is an ancestor of both. One approach finds the path from the root to each node and then takes the last node common to both paths. A recursive approach descends the tree: if both nodes are in the left subtree, recurse left; if both in the right, recurse right; otherwise the current node is the LCA. The LCA is a core tree query with applications in routing, kinship, and range queries.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Trees

**What it is.** A hierarchical structure — a root with children recursively — where each node has exactly one parent (except the root).

**Height and depth.** Height is the longest path from any node to a leaf; depth is the distance from the root. Depth < height < log₂(n) only for balanced trees.

**Types of trees.** Binary, n-ary, binary search, complete, full, perfect, heaps, tries.

**Traversals.**
- **PreOrder** — visit root, then left, then right.
- **PostOrder** — left, right, then root.
- **InOrder** — left, root, right (the one that gives sorted order in a BST).
- **Level Order** — BFS through the tree, level by level.
- **Spiral Level Order** — BFS alternating direction per level.

**Other useful operations.**
- **Size** — total nodes (recursive \`size(left) + size(right) + 1\`).
- **LCA** — the lowest common ancestor of two nodes; find it recursively by comparing the path.

**Destructor.** Every recursive tree needs a destructor to free nodes — otherwise the memory leaks.`,
    notes: {
      c: 'Manual \`struct Node\`, \`malloc\`/\`free\`, recursion for traversal; \`q\` queue for level-order.',
      cpp: '\`struct Node\`, often \`unique_ptr\` or shared via \`shared_ptr\` in real code; recursion for pre/post/in-order, queue for level order.',
      java: '\`Node\` class; recursion for pre/post/in-order; \`Queue<Node>\` for level order; GC manages memory.',
      python: 'Custom \`Node\` class; recursion for pre/post/in-order; \`deque\` for level order; GC manages memory.',
    },
  },
  {
    id: 'binary-search-tree',
    monogram: 'BS',
    title: "Binary search tree",
    blurb: "Why BSTs, search (recursive/iterative), insertion, deletion, floor/ceil, kth smallest.",
    topics: [
      { title: "Why Binary Search Trees", explanation: `A binary search tree is an ordered structure in which every node's left subtree holds smaller keys and its right subtree holds larger keys. This invariant lets you search, insert, and delete in \`O(log n)\` on a balanced tree, because each comparison discards a whole subtree. The ordering is the point: the tree is sorted by structure, so a search is a descent guided by comparisons, and a balanced tree keeps that descent logarithmic. It combines ordering with the speed of binary search.` },
      { title: "Search in a BST (Recursive)", explanation: `To search recursively, compare the target with the current node. If the target is smaller, recurse into the left subtree; if larger, recurse into the right; if equal, you have found it. The base case is a null node, meaning the target is not present. Each comparison narrows the search to one subtree, so a balanced tree reaches the answer in \`O(log n)\`. The recursion mirrors the tree's own structure, making the search logic almost a direct translation of the ordering invariant.` },
      { title: "Search in BST (Iterative)", explanation: `The same descent written as a loop: start at the root, and while the current node is not null, compare the target and move left or right accordingly, stopping on a match. It avoids the recursion's stack overhead and is easy to make tail-efficient. The logic is identical to the recursive version — each step discards a subtree based on the comparison — but the iteration manages the descent explicitly with a current-pointer variable instead of recursive calls.` },
      { title: "Insertion in BST", explanation: `To insert, walk down the tree comparing the new key with each node, going left if smaller and right if larger, until you reach a null spot. Place the new node there. Both the recursive and iterative versions are the same descent — the difference is only how the walk is written. The result preserves the ordering invariant: the new node lands in the only position where every left subtree stays smaller and every right subtree stays larger.` },
      { title: "Insertion in BST (Recursive)", explanation: `The recursive insertion compares the new key with the current node and recurses into the appropriate subtree, attaching the new node as a leaf when it reaches null. The recursive return then relinks the pointer on the way back up, so each level's pointer is updated to point at the (possibly new) subtree root. It is a clean expression of the descent: the recursion carries the comparison down and the assignment back up, maintaining the BST invariant at every level.` },
      { title: "Deletion in a BST", explanation: `Deletion has three cases. A node with no children is simply removed. A node with one child is replaced by its child. A node with two children is replaced by its in-order successor (the smallest node in its right subtree) or its in-order predecessor (the largest in its left), which is then itself deleted. The two-child case is the subtle one: the successor takes the node's place and preserves the ordering, because it is the next key in sorted order.` },
      { title: "Floor in BST", explanation: `The floor of a key is the largest key in the tree that is less than or equal to the target. Walk down the tree, and whenever the current node's key is less than or equal to the target, record it as a candidate floor and move right to look for something larger but still within bounds; otherwise move left. The last recorded candidate is the floor. It is a single \`O(log n)\` descent that tracks the best valid key seen so far, exploiting the tree's ordering.` },
      { title: "Ceil in BST", explanation: `The ceil of a key is the smallest key in the tree that is greater than or equal to the target. Walk down the tree, and whenever the current node's key is greater than or equal to the target, record it as a candidate ceil and move left to look for something smaller but still within bounds; otherwise move right. The last recorded candidate is the ceil. Like floor, it is a single \`O(log n)\` descent that keeps the best valid key, the mirror image of the floor search.` },
      { title: "Kth Smallest in BST", explanation: `The k-th smallest key is found by an in-order traversal, which visits keys in sorted order, counting until the k-th node is reached. The cost is \`O(n)\` in the worst case because you may have to visit up to k nodes (and all n if k is large). A balanced tree can be augmented with subtree sizes to answer this in \`O(log n)\`, but the standard traversal-based method is the straightforward approach: in-order gives sorted order, so the k-th visited node is the k-th smallest.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Binary search tree

**Why BSTs.** An ordered structure — every node in the left subtree is smaller, every node in the right subtree is larger. That invariant gives \`O(log n)\` operations on a balanced tree.

**Search.**
- Recursive — if the target < node, go left; if > node, go right; if equal, found.
- Iterative — the same walk with a loop.

**Insertion.** Walk down until you find an empty spot, then insert — the recursive and iterative versions are just the same descent written differently.

**Deletion.**
- No children — remove the node.
- One child — replace the node with its child.
- Two children — replace the node with the in-order successor (or predecessor).

**Floor and ceil.**
- Floor — the largest key \u2264 target.
- Ceil — the smallest key \u2265 target.

**Kth smallest.** Do an in-order traversal and count to the \`k\`th node — \`O(n)\`.`,
    notes: {
      c: 'Manual \`struct Node\` with \`malloc\`/\`free\`; no built-in BST — write it or use a balanced-tree library.',
      cpp: '\`std::map\` is a balanced BST; manual BST via \`struct Node\` is also fine. \`std::set\` for search/insert.',
      java: 'TreeSet / TreeMap are built-in BSTs; manual \`Node\` for learning. \`TreeMap\` gives floor/ceiling natively via \`floorKey\`/\`ceilingKey\`.',
      python: 'No built-in BST — write one or use \`sortedcontainers.SortedList\`; a manual \`Node\` class is the standard learning path.',
    },
  },
  {
    id: 'hashing',
    monogram: 'HA',
    title: "Hashing",
    blurb: "Introduction and applications, direct address tables, hash functions, collision handling, sets, maps.",
    topics: [
      { title: "Introduction and applications", explanation: `Hashing stores items so that lookup is \`O(1)\` average time: a hash function maps a key to a slot in a table, and the item is placed in that slot. When the function spreads keys well, you reach any item in constant time regardless of how many items there are. The applications are the places where constant-time lookup matters most — dictionaries and maps, sets for membership testing, caches, and hash-table indexes. Hashing is the backbone of fast key-based storage.` },
      { title: "Direct address tables", explanation: `A direct address table uses the key itself as the index: \`table[key] = value\`. There is no hash function — the key is already a valid index into the array. This works only when the key space is small and dense, because the table must have a slot for every possible key, even unused ones. For a small, known set of keys, it is the simplest and fastest scheme, since access is a direct array index with no computation.` },
      { title: "Hash Functions", explanation: `A hash function maps a key to a slot with \`hash(key) = f(key) mod tableSize\`. The goal is a good spread — keys should land evenly across slots so that few slots are overloaded. A perfect function that never collides is ideal but rare; what matters more is that the function distributes keys uniformly and is cheap to compute. A good hash keeps the average lookup \`O(1)\`; a poor one piles keys into a few slots, degrading performance toward \`O(n)\` on those collisions.` },
      { title: "Collision Handling", explanation: `A collision occurs when two keys hash to the same slot. There are two main strategies. Chaining keeps a list (the chain) at each slot and stores all colliding keys in it. Open addressing places each key in the table itself and probes for the next available slot when a collision occurs. The choice affects memory layout and how the table handles load: chaining tolerates higher load but uses pointers, while open addressing keeps items in a compact array but must probe on collisions.` },
      { title: "Chaining", explanation: `In chaining, each slot holds a small linked list (or dynamic array) called a chain, and every key that hashes to that slot is stored in it. A lookup walks the chain at the hashed slot until it finds the key; insert adds to the chain; deletion removes from it. The average cost is \`O(1)\` when the table is not overloaded, because chains stay short. Chaining is simple to implement and degrades gracefully — even under load, a lookup only scans its own chain — which makes it a robust default.` },
      { title: "Linear Probing", explanation: `Linear probing is an open-addressing strategy: when a key hashes to an occupied slot, probe the next slot forward, and the next, until an empty slot is found. The key is stored in that first empty slot, keeping all items in the array without chains. Lookup follows the same probe sequence, and deletion marks a slot as deleted rather than empty so later probes still work. Linear probing keeps the table compact and has good cache behaviour, but clusters of occupied slots can form and slow probing as load grows.` },
      { title: "Unordered Set", explanation: `An unordered set stores a collection of values with \`O(1)\` average insert, remove, and membership-test (the "is it in the set?") operations. It is backed by a hash table: each value is hashed to a slot and stored in that slot's chain or probe position. The set does not care about order — only whether a value is present. It is the standard structure for fast membership tests, used whenever you need to check membership without sorting or scanning.` },
      { title: "Unordered Map", explanation: `An unordered map (hash map) stores key-value pairs with \`O(1)\` average insert, remove, and lookup. Each key is hashed to a slot, and the value is stored alongside it, so a lookup by key retrieves the value directly without searching. This is the native hash map of every modern language and the structure behind dictionaries, caches, and indexes. Its average-case speed comes from the hash function's spread and the collision strategy, giving constant-time access to arbitrary keys.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Hashing

**What it is.** A way to store items so that lookup is \`O(1)\` average — a hash function maps a key to a slot in a table, and the item is placed in that slot.

**Direct address tables.** \`table[key] = value\` — the key itself is the index. Works only when the key space is small and dense.

**Hash functions.** \`hash(key) = f(key) mod tableSize\` — the goal is a good spread, not a perfect function.

**Collision handling.** When two keys hash to the same slot:
- **Chaining** — each slot is a small list (the chain); store all collisions in it.
- **Linear probing** — probe the next slot forward until an empty one is found.

**Unordered set / unordered map.** A set stores values with \`O(1)\` average lookup; a map stores key-value pairs the same way. These are the native data structures in every modern language.

**Applications.** Dictionaries/maps, caches, set membership, hash table indexes.`,
    notes: {
      c: 'No built-in hash map — implement with chaining (dynamic arrays of linked lists) or linear probing (open addressing).',
      cpp: '\`std::unordered_map\` / \`std::unordered_set\` (chaining/open addressing); \`std::map\`/\`std::set\` for ordered.',
      java: '\`HashMap\` / \`HashSet\` — \`O(1)\` average. \`TreeMap\` / \`TreeSet\` for ordered.',
      python: '\`dict\` / \`set\` — \`O(1)\` average; insertion order is preserved; iteration is in insertion order.',
    },
  },
  {
    id: 'graphs',
    monogram: 'GR',
    title: "Graphs",
    blurb: "Basics, terminology, implementation, DFS, BFS, path finding, MST, cycle detection, Kruskal, Prim, Dijkstra.",
    topics: [
      { title: "Basics", explanation: `A graph is a general structure of vertices connected by edges, used to model relationships and paths between things. Unlike arrays or trees, there is no inherent ordering or hierarchy — any vertex can connect to any other, in any pattern. This freedom makes graphs the right model for anything pairwise-relational: networks, maps, dependencies, and schedules. The basic idea — a set of nodes and the links between them — is the foundation of a large family of algorithms.` },
      { title: "Introduction to Graphs", explanation: `Formally, a graph is a set of vertices together with a set of edges, each edge connecting a pair of vertices. Edges may be directed (flowing one way, like a one-way street) or undirected (bidirectional), and weighted (carrying a cost, like a distance) or unweighted. These two axes — direction and weight — define which algorithms apply. A directed graph can express asymmetry; a weighted graph can express cost, enabling shortest-path and minimum-spanning-tree problems.` },
      { title: "Importance of Graphs as Data Structures", explanation: `Graphs model anything where the structure is pairwise-relational. Shortest-path problems find the cheapest route between points; connectivity questions determine what is reachable from where; scheduling and dependency resolution order tasks that constrain one another; and networks represent physical or logical connections. Because real-world relationships are rarely hierarchical, graphs are the natural general-purpose structure for relational problems, and many algorithms (search, connectivity, paths) are defined on them.` },
      { title: "Graph Terminology", explanation: `Graph vocabulary is precise. A vertex (or node) is one of the elements. An edge is a connection between two vertices. The degree of a vertex is the number of edges incident to it. An edge is directed (has an arrow) or undirected; weighted (has a cost) or unweighted. A path is a sequence of connected vertices; a cycle is a path that returns to its start. A connected component is a maximal set of vertices where any two are connected by a path. These terms name the properties every graph algorithm manipulates.` },
      { title: "Graph implementation", explanation: `A graph is stored in one of two main ways. An adjacency list keeps one list of neighbours per vertex, using \`O(V + E)\` memory — proportional to vertices plus edges — which suits sparse graphs. An adjacency matrix is a \`V × V\` table of 0/1 (or weights), using \`O(V²)\` memory and giving \`O(1)\` edge lookup, which suits dense graphs. The choice is a trade-off: the list is memory-efficient and iteration-friendly for sparse graphs; the matrix is simple and fast for existence checks on dense graphs.` },
      { title: "DFS", explanation: `Depth-first search explores as deeply as possible along each branch before backtracking, using a stack (or recursion) to hold the path. It goes to the end of one branch, then retreats and tries the next. DFS is good for path-existence questions, cycle detection, and tasks where you want to explore a branch fully before moving on. Its cost is \`O(V + E)\` — every vertex and edge is visited — and the stack gives it the depth-first discipline.` },
      { title: "BFS", explanation: `Breadth-first search explores level by level, using a queue to hold the frontier of vertices to visit. It visits all neighbours of the current vertex before moving to the next level, so it reaches vertices in order of their distance from the start. In an unweighted graph, BFS finds the shortest path (in number of edges) to every reachable vertex. Its cost is \`O(V + E)\`, and the queue gives it the level-by-level discipline that makes it the standard for shortest-path-in-unweighted-graphs.` },
      { title: "Path finding algorithms", explanation: `Path-finding algorithms differ by what the edges cost. In an unweighted graph, DFS or BFS finds a path, and BFS specifically gives the shortest path by edge count. In a weighted graph, Dijkstra finds the shortest path by total cost, relaxing edges to progressively find shorter routes. The algorithm you choose depends on the edge costs: no weights means a plain search suffices; positive weights require a cost-aware algorithm like Dijkstra.` },
      { title: "Union Find Problem", explanation: `Union-find (disjoint-set) tracks connectivity between elements. The \`find\` operation returns the representative (root) of an element's set, with path compression making it nearly constant; the \`union\` operation merges two sets by linking their roots. With path compression and union by rank, operations are near-constant amortised. It is the engine behind Kruskal's algorithm and any problem where you repeatedly merge and query connected groups, giving efficient connectivity tracking without rebuilding sets.` },
      { title: "Minimum Spanning Trees", explanation: `A minimum spanning tree (MST) is a tree that connects every vertex of a weighted graph with the minimum total edge weight. It is a spanning tree — it reaches all vertices without cycles — and among all such trees it has the smallest sum of edge costs. MSTs model the cheapest way to connect a network: laying cable, roads, or pipes between locations at minimum cost. Both Kruskal's and Prim's algorithms compute an MST, each taking a different approach to choosing edges.` },
      { title: "Detecting Cycles in MST", explanation: `When building an MST, a cycle means an edge is redundant: it reconnects two vertices that are already connected by a path, so adding it would not help span the graph. Kruskal's algorithm detects this using union-find — before adding an edge, it checks whether the two endpoints are already in the same set; if they are, the edge would form a cycle and is skipped. This cycle check is how Kruskal guarantees the result is a tree rather than a graph with redundant edges.` },
      { title: "Weighted and Directed Graphs", explanation: `Weighted edges carry a cost, which changes what "shortest" or "minimum" means — you optimise the sum of weights, not the number of edges. Directed edges flow one way, so reachability is asymmetric: an edge from A to B does not imply a route from B to A. Both properties matter for path-finding: weights require cost-aware algorithms like Dijkstra, and direction constrains which paths exist. A graph can be both weighted and directed, combining cost and asymmetry.` },
      { title: "Cycle Detection in Graphs", explanation: `Cycle detection asks whether a graph contains a path that returns to its start. In a directed graph, a DFS that finds an edge leading back to a node already on the current recursion stack has found a cycle — the stack holds the path being explored, so a back-edge to a stacked node closes a loop. In an undirected graph, you simply avoid treating the edge you came from as a cycle. The DFS approach costs \`O(V + E)\` and is the standard method for detecting cycles during traversal.` },
      { title: "Kruskal's algorithm", explanation: `Kruskal's algorithm builds an MST by sorting all edges by weight and adding them one at a time, in increasing order, as long as each edge does not form a cycle (checked with union-find). The result is a spanning tree of minimum total weight. Its cost is dominated by the sort — \`O(E log E)\` — and the simplicity of "sort, then greedily add non-cyclic edges" makes it easy to implement and reason about. It is especially natural when the edge list is already available.` },
      { title: "Prim's Algorithm", explanation: `Prim's algorithm grows an MST one edge at a time from a starting vertex: maintain the set of vertices already in the tree, and repeatedly add the cheapest edge that connects the tree to a vertex outside it, using a priority queue to find that cheapest edge efficiently. It costs \`O(E log V)\` with a priority queue. Unlike Kruskal's global sort, Prim's is local and grows the tree outward, which makes it efficient for dense graphs where it can avoid examining all edges.` },
      { title: "Dijkstra's algorithm", explanation: `Dijkstra finds the shortest path from a single source to every other vertex in a weighted graph with non-negative edge costs. It maintains a distance estimate for each vertex and repeatedly selects the unvisited vertex with the smallest known distance, then relaxes its edges — updating neighbours' distances if a shorter route is found — using a priority queue. Its cost is \`O(E log V)\` with a priority queue. It is the standard single-source shortest-path algorithm for graphs with non-negative weights.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Graphs

**What it is.** A general structure — vertices connected by edges — that models relationships and paths.

**Terminology.**
- **Vertex / node** — one of the elements.
- **Edge** — a connection between two vertices (directed or undirected).
- **Degree** — number of edges incident to a vertex.
- **Directed** — has an arrow; **weighted** — has a cost/weight.

**Implementation.**
- **Adjacency list** — one list per vertex; \`O(V + E)\` memory.
- **Adjacency matrix** — a \`V x V\` matrix of 0/1.

**DFS and BFS.**
- **DFS** — explore as deep as possible, then backtrack; uses a stack.
- **BFS** — explore level by level; uses a queue; great for shortest paths in unweighted graphs.

**Path finding and MST.**
- **Dijkstra** — shortest path in a weighted graph; \`O(E log V)\` with a priority queue.
- **Kruskal** — MST via sorted edges + Union Find.
- **Prim** — MST via growing a tree, \`O(E log V)\` with a priority queue.

**Union find** — \`O(α log n)\` amortised connectivity with path compression.

**Cycle detection** — a DFS that finds an edge back to a node already on the stack.`,
    notes: {
      c: 'Adjacency list with dynamic arrays and pointers; manual memory management.',
      cpp: '\`std::vector<std::vector<int>>\` for adjacency list; \`std::priority_queue\` for Dijkstra/Prim.',
      java: '\`ArrayList<ArrayList<Integer>>\` adjacency list; \`PriorityQueue\` for Dijkstra/Prim.',
      python: 'Adjacency list as \`dict\` of \`list\`s; \`heapq\` for Dijkstra/Prim; \`collections.deque\` for BFS.',
    },
  },
  {
    id: 'heaps',
    monogram: 'HP',
    title: "Priority queues & heaps",
    blurb: "Priority queues, heaps, complete binary trees, insert/delete, implementing priority queues.",
    topics: [
      { title: "Introduction to Priority Queues", explanation: `A priority queue is an ordered structure where every dequeue returns the highest-priority (or lowest-priority) item rather than the oldest one. Unlike a plain queue's FIFO order, priority governs the order of removal, and the operations cost \`O(log n)\` rather than \`O(n)\` for a naive approach. The applications are scheduling (running the most important task first) and graph algorithms like Dijkstra, which always need the next-closest vertex. The priority queue is the abstraction these problems share.` },
      { title: "Methods to implement priority queues", explanation: `A priority queue can be implemented with an array plus a heap (the standard choice), a balanced binary search tree, or a sorted list. The heap wins because it offers \`O(1)\` peek — reading the highest-priority item without removing it — along with \`O(log n)\` insert and delete. A balanced tree gives the same operation costs but with more overhead; a sorted list gives \`O(1)\` peek but \`O(n)\` insertion. The heap's combination of cheap peek and logarithmic updates makes it the default backing structure.` },
      { title: "Introduction to heaps", explanation: `A heap is a complete binary tree with the heap property: in a min-heap, every parent is less than or equal to both its children, so the root is the smallest element; in a max-heap, every parent is greater than or equal to its children, so the root is the largest. The property guarantees that the extreme element is always at the root, ready for \`O(1)\` access. Heaps are the structure behind priority queues and are also used for selection and heap-sort.` },
      { title: "Introduction to Complete Binary Trees and its implementation", explanation: `A complete binary tree has every level full except possibly the last, which is filled left to right. This shape implies a height of \`O(log n)\`, which is why heap operations are logarithmic. Because the tree is complete, it can be stored in a plain array: for the element at index \`i\`, the left child is at \`2i+1\` and the right child at \`2i+2\`, and the parent is at \`(i-1)/2\`. This array representation is compact and cache-friendly, and it is how heaps are almost always implemented.` },
      { title: "Insert and Delete operations in heaps", explanation: `Insert places the new element at the end of the array and sifts it up — swapping with its parent while it violates the heap property — restoring the tree in \`O(log n)\`. Delete removes the root, moves the last element to the root, and sifts it down — swapping with the smaller (or larger) child while the property is violated — also \`O(log n)\`. The sift-up and sift-down are the heart of heap maintenance: each walks one level at a time along a single root-to-leaf path, so the cost is proportional to the height.` },
      { title: "Implementing priority queues", explanation: `A priority queue is implemented as a heap over an array, using the index arithmetic (parent at \`(i-1)/2\`, children at \`2i+1\` and \`2i+2\`) for the sift operations, or as a heap behind a priority_queue wrapper that exposes \`push\`, \`pop\`, and \`top\`. The result gives \`O(1)\` peek and \`O(log n)\` insert and delete. Whether you write the heap yourself or use the language's built-in priority queue, the underlying structure and costs are the same — the heap is the standard backing for the abstraction.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Priority queues & heaps

**Priority queues.** An ordered structure where every \`dequeue\` returns the item with the highest (or lowest) priority — \`O(log n)\`, not \`O(n)\`.

**Heaps.** A complete binary tree with a heap property:
- **Min-heap** — parent \u2264 both children (root is the smallest).
- **Max-heap** — parent \u2265 both children (root is the largest).

**Complete binary trees.** Every level is full except possibly the last; leaves are left-justified.

**Insertion.** Place at the end, then \`sift up\` — compare with the parent, swap while it violates the heap property; \`O(log n)\`.

**Deletion.** Remove the root, move the last node to the root, \`sift down\` — compare with the smaller/larger child, swap until the property is restored; \`O(log n)\`.

**Implementing a priority queue.** Heaps can be implemented with arrays (parent at \`(i-1)/2\`, children at \`2i+1\`/\`2i+2\`) or with balanced trees — heaps are the standard choice because \`O(1)\` peek.`,
    notes: {
      c: 'Array-based heap with manual \`sift_up\`/\`sift_down\`; \`O(log n)\` operations.',
      cpp: '\`std::priority_queue\` — \`push\`/\`pop\`/\`top\`, \`O(log n)\` \`pop\`/\`push\`, \`O(1)\` \`top\`.',
      java: '\`PriorityQueue<E>\` — \`offer\`/\`poll\`/\`peek\`, min-heap by default (\`PriorityQueue(Collections.reverseOrder())\` for max).',
      python: '\`heapq\` — \`heappush\`/\`heappop\`/\`heapreplace\`, min-heap; for max, push negatives.',
    },
  },
  {
    id: 'tries',
    monogram: 'TI',
    title: "Tries",
    blurb: "Introduction, node class, insert/search/remove, types of tries, Huffman coding.",
    topics: [
      { title: "Introduction to Tries", explanation: `A trie is a tree of characters where every path from the root spells a word. Instead of storing whole strings in nodes, the trie branches one character per level, so words that share a prefix share the path for that prefix. This makes prefix lookup fast — you walk the prefix characters and then everything under that node is a match — which is ideal when you have many strings that share prefixes. Tries trade memory for prefix-aware speed.` },
      { title: "Making a Trie Node class", explanation: `A trie node holds a map of children — one entry per possible next character — and an \`isEnd\` flag marking whether the path to this node completes a word. The leaf node (the last character of a word) carries the \`isEnd\` flag, and often the full word is associated with the end node. Building the node class around a children map (rather than a fixed-size array) lets the trie branch only on the characters that actually appear, keeping it compact for sparse character sets.` },
      { title: "Insert, Search and Remove operation in Tries", explanation: `Insert walks the trie following the characters of the word, creating child nodes for any character that is not yet present, and flags the final node with \`isEnd\`. Search walks the same path; if it reaches a node flagged \`isEnd\`, the word is present, otherwise not. Remove walks to the end node and clears its \`isEnd\` flag, then prunes any childless intermediate nodes so they no longer take up space. Each operation's cost is proportional to the word's length.` },
      { title: "Types of Tries", explanation: `Tries come in several forms. A Unicode trie branches on each Unicode code point rather than a fixed byte or character set, handling multilingual text. A prefix trie branches on character prefixes (the usual form); a suffix trie can be built on reversed strings to handle suffix queries. Huffman-coded tries are built from symbol frequencies for compression. The variants differ in what they branch on and what they are optimised for — prefix lookup, suffix lookup, or frequency-based compression.` },
      { title: "Huffman Coding", explanation: `Huffman coding builds a trie-like structure from the frequencies of symbols: frequent symbols get short codes and rare symbols get long codes, producing a prefix code (no code is a prefix of another). The tree is constructed by repeatedly merging the two least-frequent nodes, and the resulting codes are optimal for the given frequencies — the smallest possible average code length. Huffman coding is the classic example of a frequency-weighted trie used for lossless compression.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Tries

**What it is.** A tree of characters — every path from the root spells a word. Great when you want ordered lookup of many strings sharing prefixes.

**Node class.** A trie node holds \`children\` (one per letter) and an \`isEnd\` flag; the leaf stores the full word.

**Operations.**
- **Insert** — walk the node chain, create missing child nodes.
- **Search** — walk the chain; if it reaches a leaf marked \`isEnd\`, found.
- **Remove** — walk the chain; at the leaf, if flagged, clear the flag; if the leaf has no children, remove it from its parent.

**Types of tries.**
- **Unicode / multi-level** — branch on one-character prefixes.
- **Suffix / prefix tries** — depending on whether the edge labels are prefixes or suffixes.

**Huffman coding.** A trie-like structure built from frequencies — short codes for frequent symbols, long codes for rare ones.`,
    notes: {
      c: 'Manual \`struct TrieNode\` with \`next\` pointers / an array of children — no built-in trie.',
      cpp: 'Manual \`struct TrieNode\`, often \`std::map<char, TrieNode*>\` instead of a fixed-size array — \`O(1)\`-ish per step.',
      java: 'Manual \`TrieNode\` class — \`Map<Character, TrieNode>\`. No built-in trie.',
      python: 'No built-in trie — a \`dict\`-backed \`TrieNode\` or a recursive function; equal to the manual Java version.',
    },
  },
  {
    id: 'bit-manipulation',
    monogram: 'BM',
    title: "Bit manipulation & modulo arithmetic",
    blurb: "Flip ith bit, odd-even, shift operators, clear bits from LSB, power of 2, nth bit, modulo.",
    topics: [
      { title: "Flip ith bit", explanation: `To flip the i-th bit of a number, XOR it with a mask that has a 1 only at that position: \`x ^ (1 << i)\`. XOR toggles the bits where the mask is 1 and leaves the rest unchanged, so the mask singles out exactly the bit to flip. This is an \`O(1)\` operation — no loop, no arithmetic beyond the shift. Flipping bits directly is the basis of many bit tricks, and the single-bit mask is the tool that targets any one bit.` },
      { title: "Check Odd-Even", explanation: `To test whether a number is odd or even, look at its least significant bit with \`x & 1\`. An even number ends in 0, so the result is 0; an odd number ends in 1, so the result is 1. Because this is a single bitwise AND, it is \`O(1)\` and cheaper than a modulo. The LSB is the parity bit, and reading it directly is the simplest and fastest odd-even test.` },
      { title: "Introduction & Shift Operators", explanation: `Shift operators move bits left or right. A left shift \`<<\` multiplies by a power of two: \`x << k\` is \`x × 2^k\`. A right shift \`>>\` divides by a power of two for unsigned values: \`x >> k\` is \`x / 2^k\`. Bit operations are predictable and \`O(1)\`, so shifts are the efficient way to multiply or divide by powers of two and the building block of bit manipulation. Multiplication and division by constant powers of two become single instructions.` },
      { title: "Clear All Bits From LSB", explanation: `To clear the lowest set bit, AND the number with one less than itself: \`x & (x - 1)\`. Subtracting 1 from a number flips the lowest set bit to 0 and all lower bits to 1, so the AND removes exactly that lowest set bit and leaves the higher bits unchanged. Repeating this operation clears the set bits one at a time from the least significant end, which is a fast way to count or iterate the set bits — each iteration runs in \`O(1)\`.` },
      { title: "Remaining Bitwise Operators", explanation: `The remaining bitwise operators complete the toolkit. \`^\` (XOR) flips bits — 1 where the inputs differ, 0 where they match. \`&\` (AND) masks bits — 1 only where both inputs are 1, so it selects or clears bits. \`|\` (OR) sets bits — 1 where either input is 1, so it turns bits on. \`~\` (NOT) flips all bits. Together with shifts, these let you read, set, clear, and toggle any group of bits directly at the hardware level, all in \`O(1)\`.` },
      { title: "Check Power of 2", explanation: `A number is a power of two if it has exactly one set bit, which is tested with \`x > 0 && (x & (x - 1)) == 0\`. Subtracting 1 from a power of two clears its only set bit and fills the lower bits, so the AND is zero; for any number with more than one set bit, the AND is non-zero. The \`x > 0\` guard excludes zero, which would otherwise pass the bit test. This is an \`O(1)\` one-liner that checks the single-bit property.` },
      { title: "Check nth bit", explanation: `To check whether the n-th bit of a number is set, shift the bit down to position 0 and mask it: \`(x >> n) & 1\`. The right shift brings the target bit to the least significant position, and the \`& 1\` reads just that bit. The result is 1 if the bit is set and 0 if it is clear. Like the other bit tests, it is \`O(1)\`, and it works for any position n by moving the bit of interest into a known place.` },
      { title: "Modulo Operations", explanation: `Modulo gives the remainder of a division: \`a mod m\` is what is left after dividing \`a\` by \`m\`. For a power-of-two modulus, the remainder can be computed with a bitwise AND: \`a & (m - 1)\` equals \`a mod m\` when \`m\` is a power of two, because the lower bits are exactly the remainder. For general moduli, you reduce the operands before combining them, so large numbers can be handled by reducing each part modulo \`m\` first and combining the results.` },
      { title: "Modulo Properties", explanation: `Modulo has arithmetic properties that let you simplify expressions. Addition: \`(a + b) mod m = ((a mod m) + (b mod m)) mod m\` — you can reduce each term first, then add and reduce again. Subtraction: \`(a - b) mod m = ((a mod m) - (b mod m) + m) mod m\` — the extra \`+ m\` keeps the result non-negative. Multiplication works the same way: reduce the factors first, then multiply and reduce. These properties are what make modular arithmetic practical for large numbers — you never have to hold the full value.` },
      { title: "Modulo Operations - Continue", explanation: `For very large numbers that cannot be held in a single integer, compute the modulo by processing the number left to right, applying the modulo at each digit: maintain a running remainder, multiply it by the base and add the next digit, and reduce modulo \`m\` at each step. For negative results, add \`m\` to the result before taking the final modulo, so the answer lands in the standard non-negative range. These techniques let you work with numbers far larger than the native integer type.` },
      { title: "Number Of Balanced Binary Trees", explanation: `The number of balanced binary trees (or ways to place n pairs of brackets) is given by the Catalan numbers: \`T(n) = Catalan(n) = C(2n, n) / (n+1)\`, where \`C(2n, n)\` is the binomial coefficient. The Catalan numbers count the distinct structural arrangements that share a common recursive shape — the same sequence counts valid bracket expressions, binary tree shapes, and several other combinatorial objects. Computing \`T(n)\` uses the formula rather than enumerating trees, giving the count directly.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Bit manipulation & modulo arithmetic

**Why bit manipulation.** Directly reading and setting bits is \`O(1)\`, and many algorithms use \`O(1)\` bit tricks instead of \`O(n)\` arithmetic.

**Core operators.**
- \`<<\` — shift left (multiply by \`2^k\`).
- \`>>\` — shift right (divide by \`2^k\` for unsigned).
- \`^\` — XOR (flipping bits).
- \`&\` — AND (masking).
- \`|\` — OR (setting bits).
- \`~\` — NOT (flipping all bits).

**Flip ith bit.** \`x ^ (1 << i)\` — XOR with a single-bit mask.

**Odd-even.** \`x & 1\` — the least significant bit; 0 means even.

**Clear all bits from LSB.** \`x & (x - 1)\` — removes the lowest set bit.

**Power of 2.** \`x > 0 && (x & (x - 1)) == 0\` — in binary, a power of 2 has exactly one set bit.

**Search nth bit.** \`(x >> n) & 1\`.

**Modulo arithmetic.** \`(a mod m) + (b mod m)\` — when \`a, b\` are positive, the sum is \`(a mod m + b mod m) mod m\`; and \`(a mod m) \u00D7 (b mod m)\` — apply the same trick to multiplication. The number of balanced binary trees \`T(n) = Catalan(n) = C(2n, n)/(n+1)\`.`,
    notes: {
      c: '\`int\` / \`long\` / \`unsigned\` are fixed-width — bitwise ops are predictable.',
      cpp: 'Same; \`std::bitset\` for template-known shapes; \`unsigned\` for unsigned shift semantics.',
      java: '\`int\` / \`long\` are signed 32/64-bit; \`>>>\` is unsigned-shift right; bit ops are well-defined.',
      python: '\`int\` is arbitrary-precision — bit ops work for any \`n\`; no overflow, but \`>>\` on negatives sign-extends.',
    },
  },
];
